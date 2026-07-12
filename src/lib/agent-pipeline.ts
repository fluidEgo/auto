/**
 * Agent Pipeline — 4-Step State Machine (Tool-RAG Architecture)
 *
 * Instead of a bloated system prompt with all tool schemas, this pipeline
 * uses Just-In-Time schema injection to keep Qwen-3B's context window minimal:
 *
 *   1. ROUTE    → Micro-prompt with tool names only → TOOL:<name> or DIRECT_ANSWER
 *   2. EXTRACT  → Inject ONLY the selected tool's schema → JSON arguments
 *   3. EXECUTE  → Run the tool via MCP server → structured result
 *   4. SYNTHESIZE → Pass tool output to LLM → human-readable response
 *
 * Each prompt is kept under ~100 tokens to prevent context degradation.
 * Includes a hallucination fallback: if JSON extraction fails, retry once.
 */

import { callLLM, streamLLM, checkOllamaAvailable, setSimulationMode, configWithModel, resetSimulationFlag } from "./llm-client";
import {
  getRoutingManifest,
  getToolSchemaAsJson,
  executeTool,
  toolRegistry,
} from "./mcp-server";

// ─── Pipeline Types ──────────────────────────────────────────────────────────

export type PipelineStage = "routing" | "extracting" | "executing" | "synthesizing" | "direct" | "done" | "error";

export interface PipelineStep {
  stage: PipelineStage;
  label: string;
  icon: string;
  detail?: string;
  timestamp: number;
  durationMs?: number;
}

export interface PipelineResult {
  response: string;
  steps: PipelineStep[];
  toolUsed: string | null;
  toolArgs: Record<string, unknown> | null;
  toolResult: unknown;
  error?: string;
  model?: string;
}

// ─── Minimal Prompts (each < 100 tokens) ─────────────────────────────────────

const ROUTING_SYSTEM = `You are a classifier. Read the user message and decide:
- If it needs a tool, output: TOOL: <tool_name>
- If you can answer directly, output: DIRECT_ANSWER

Available tools:
{{TOOLS}}

Respond ONLY with "TOOL: <name>" or "DIRECT_ANSWER". No explanation.`;

const EXTRACTION_SYSTEM = `You extract JSON arguments for a tool call.
Output ONLY valid JSON matching this schema. No explanation, no markdown.

{{SCHEMA}}`;

const EXTRACTION_CORRECTION = `Your previous JSON was invalid. Fix it.
Output ONLY valid JSON. No explanation, no markdown.

{{SCHEMA}}

Previous (broken) output: {{PREVIOUS}}`;

const SYNTHESIS_SYSTEM = `You received a tool result. Write a clear, helpful response for the user.
Be concise. Use markdown formatting where helpful.`;

const DIRECT_SYSTEM = `You are a helpful AI assistant. Answer the user's question directly and concisely.
You have access to tools (weather, search, calculator) — suggest using them if relevant.`;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function safeJsonParse(input: string): Record<string, unknown> | null {
  // Try direct parse
  try {
    const parsed = JSON.parse(input);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // continue
  }

  // Try extracting JSON from markdown code blocks
  const codeBlockMatch = input.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (codeBlockMatch) {
    try {
      const parsed = JSON.parse(codeBlockMatch[1].trim());
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // continue
    }
  }

  // Try finding first { ... } block
  const braceMatch = input.match(/\{[\s\S]*\}/);
  if (braceMatch) {
    try {
      const parsed = JSON.parse(braceMatch[0]);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // continue
    }
  }

  return null;
}

// ─── Pipeline Implementation ──────────────────────────────────────────────────

/**
 * Run the full 4-step agent pipeline for a user message.
 * Returns the final response and all pipeline steps for UI rendering.
 */
export async function runPipeline(userMessage: string, modelName?: string): Promise<PipelineResult> {
  const steps: PipelineStep[] = [];
  const startTime = Date.now();
  const llmConfig = modelName ? configWithModel(modelName) : undefined;

  // Check Ollama availability at pipeline start
  resetSimulationFlag();
  const ollamaAvailable = await checkOllamaAvailable();
  if (!ollamaAvailable) {
    setSimulationMode(true);
    steps.push({
      stage: "routing",
      label: "Simulation Mode",
      icon: "🤖",
      detail: `Ollama not reachable — simulating with ${modelName || "qwen2.5:3b"}.`,
      timestamp: Date.now(),
    });
  }

  try {
    // ─── STEP 1: SEMANTIC ROUTING ─────────────────────────────────────────
    const routeStart = Date.now();
    steps.push({
      stage: "routing",
      label: "Routing",
      icon: "🤔",
      detail: `Classifying intent [${modelName || "qwen2.5:3b"}]...`,
      timestamp: Date.now(),
    });

    const routingPrompt = ROUTING_SYSTEM.replace("{{TOOLS}}", getRoutingManifest());
    const routingResponse = await callLLM(userMessage, routingPrompt, llmConfig);
    const routeTime = Date.now() - routeStart;

    steps[steps.length - 1].durationMs = routeTime;

    // Parse routing response
    const toolMatch = routingResponse.match(/TOOL:\s*(\w+)/);
    const isDirectAnswer = routingResponse.includes("DIRECT_ANSWER") && !toolMatch;

    if (isDirectAnswer) {
      // ─── DIRECT ANSWER PATH ────────────────────────────────────────────
      steps.push({
        stage: "direct",
        label: "Direct Answer",
        icon: "💬",
        detail: "No tool needed — answering directly",
        timestamp: Date.now(),
      });

      steps.push({
        stage: "synthesizing",
        label: "Generating Response",
        icon: "✨",
        detail: "Composing answer...",
        timestamp: Date.now(),
      });

      const directResponse = await callLLM(userMessage, DIRECT_SYSTEM, llmConfig);

      steps[steps.length - 1].durationMs = Date.now() - startTime;
      steps[steps.length - 1].label = "Done";

      return {
        response: directResponse,
        steps: [
          ...steps,
          { stage: "done", label: "Done", icon: "✅", timestamp: Date.now(), durationMs: Date.now() - startTime, detail: modelName },
        ],
        toolUsed: null,
        toolArgs: null,
        toolResult: null,
        model: modelName,
      };
    }

    if (!toolMatch) {
      // Fallback: if routing is ambiguous, answer directly
      steps.push({
        stage: "direct",
        label: "Direct Answer",
        icon: "💬",
        detail: "Could not determine tool — answering directly",
        timestamp: Date.now(),
      });

      const directResponse = await callLLM(userMessage, DIRECT_SYSTEM, llmConfig);
      return {
        response: directResponse,
        steps: [
          ...steps,
          { stage: "done", label: "Done", icon: "✅", timestamp: Date.now(), durationMs: Date.now() - startTime, detail: modelName },
        ],
        toolUsed: null,
        toolArgs: null,
        toolResult: null,
        model: modelName,
      };
    }

    const selectedTool = toolMatch[1];

    if (!toolRegistry[selectedTool]) {
      // Tool not found in registry
      steps.push({
        stage: "error",
        label: "Error",
        icon: "❌",
        detail: `Model selected unknown tool: ${selectedTool}`,
        timestamp: Date.now(),
      });
      return {
        response: `I tried to use a tool called "${selectedTool}" but it doesn't exist. Available tools: ${Object.keys(toolRegistry).join(", ")}.`,
        steps: [
          ...steps,
          { stage: "done", label: "Done", icon: "✅", timestamp: Date.now() },
        ],
        toolUsed: selectedTool,
        toolArgs: null,
        toolResult: null,
        error: `Unknown tool: ${selectedTool}`,
        model: modelName,
      };
    }

    steps[steps.length - 1].detail = `Selected tool: ${selectedTool}`;

    // ─── STEP 2: JUST-IN-TIME SCHEMA INJECTION + PARAMETER EXTRACTION ────
    const extractStart = Date.now();
    steps.push({
      stage: "extracting",
      label: "Extracting Parameters",
      icon: "🛠️",
      detail: `Fetching schema for '${selectedTool}' and extracting arguments...`,
      timestamp: Date.now(),
    });

    const schemaJson = getToolSchemaAsJson(selectedTool);
    const extractionPrompt = EXTRACTION_SYSTEM.replace("{{SCHEMA}}", schemaJson);
    let extractionResponse = await callLLM(userMessage, extractionPrompt, llmConfig);
    let extractedArgs: Record<string, unknown> | null = null;
    let extractionAttempts = 1;

    // Try to parse JSON
    extractedArgs = safeJsonParse(extractionResponse);

    // ─── HALLUCINATION FALLBACK: Retry once with correction prompt ────────
    if (!extractedArgs) {
      steps[steps.length - 1].detail = `First attempt failed — retrying with correction...`;

      const correctionPrompt = EXTRACTION_CORRECTION
        .replace("{{SCHEMA}}", schemaJson)
        .replace("{{PREVIOUS}}", extractionResponse);
      extractionResponse = await callLLM(userMessage, correctionPrompt, llmConfig);
      extractedArgs = safeJsonParse(extractionResponse);
      extractionAttempts = 2;
    }

    const extractTime = Date.now() - extractStart;

    if (!extractedArgs) {
      steps[steps.length - 1].label = "Extraction Failed";
      steps[steps.length - 1].icon = "⚠️";
      steps[steps.length - 1].detail = `Failed after ${extractionAttempts} attempts. Raw: ${extractionResponse.slice(0, 100)}`;
      steps[steps.length - 1].durationMs = extractTime;

      return {
        response: `I tried to extract parameters for the **${selectedTool}** tool but the model produced invalid JSON after ${extractionAttempts} attempts. Please try rephrasing your request.`,
        steps: [
          ...steps,
          { stage: "done", label: "Done", icon: "✅", timestamp: Date.now() },
        ],
        toolUsed: selectedTool,
        toolArgs: null,
        toolResult: null,
        error: "JSON extraction failed after retry",
        model: modelName,
      };
    }

    steps[steps.length - 1].durationMs = extractTime;
    steps[steps.length - 1].detail = `Extracted: ${JSON.stringify(extractedArgs)}`;

    // ─── STEP 3: EXECUTE TOOL ────────────────────────────────────────────
    const execStart = Date.now();
    steps.push({
      stage: "executing",
      label: "Executing Tool",
      icon: "⚙️",
      detail: `Running ${selectedTool}(${JSON.stringify(extractedArgs)})...`,
      timestamp: Date.now(),
    });

    const toolResult = await executeTool(selectedTool, extractedArgs);
    const execTime = Date.now() - execStart;

    steps[steps.length - 1].durationMs = execTime;
    steps[steps.length - 1].detail = toolResult.success
      ? `Completed in ${toolResult.durationMs}ms`
      : `Failed: ${toolResult.error}`;

    // ─── STEP 4: SYNTHESIZE RESPONSE ─────────────────────────────────────
    const synthStart = Date.now();
    steps.push({
      stage: "synthesizing",
      label: "Synthesizing",
      icon: "✨",
      detail: "Generating human-readable response...",
      timestamp: Date.now(),
    });

    const synthesisPrompt = `User asked: ${userMessage}

Tool: ${selectedTool}
Arguments: ${JSON.stringify(extractedArgs)}
Result: ${JSON.stringify(toolResult.data)}

Write a clear, helpful response.`;

    const finalResponse = await callLLM(synthesisPrompt, SYNTHESIS_SYSTEM, llmConfig);
    const synthTime = Date.now() - synthStart;

    steps[steps.length - 1].durationMs = synthTime;
    steps[steps.length - 1].label = "Done";

    return {
      response: finalResponse,
      steps: [
        ...steps,
        { stage: "done", label: "Done", icon: "✅", timestamp: Date.now(), durationMs: Date.now() - startTime, detail: modelName },
      ],
      toolUsed: selectedTool,
      toolArgs: extractedArgs,
      toolResult: toolResult.data,
      model: modelName,
    };
  } catch (err) {
    return {
      response: `An error occurred in the agent pipeline: ${err instanceof Error ? err.message : "Unknown error"}. Please try again.`,
      steps: [
        ...steps,
        { stage: "error", label: "Error", icon: "❌", detail: err instanceof Error ? err.message : "Unknown", timestamp: Date.now() },
      ],
      toolUsed: null,
      toolArgs: null,
      toolResult: null,
      error: err instanceof Error ? err.message : "Unknown error",
      model: modelName,
    };
  }
}

/**
 * Run pipeline with streaming synthesis (yields tokens for SSE)
 */
export async function* runPipelineStreaming(userMessage: string, modelName?: string): AsyncGenerator<
  | { type: "step"; step: PipelineStep }
  | { type: "token"; content: string }
  | { type: "done"; result: PipelineResult }
> {
  const steps: PipelineStep[] = [];
  const startTime = Date.now();
  const llmConfig = modelName ? configWithModel(modelName) : undefined;

  resetSimulationFlag();
  const ollamaAvailable = await checkOllamaAvailable();
  if (!ollamaAvailable) {
    setSimulationMode(true);
    yield { type: "step", step: { stage: "routing", label: "Simulation Mode", icon: "🤖", detail: `Simulating with ${modelName || "qwen2.5:3b"}`, timestamp: Date.now() } };
  }

  try {
    // STEP 1: ROUTING
    const routeStep: PipelineStep = { stage: "routing", label: "Routing", icon: "🤔", detail: `Classifying intent [${modelName || "qwen2.5:3b"}]...`, timestamp: Date.now() };
    yield { type: "step", step: routeStep };

    const routingPrompt = ROUTING_SYSTEM.replace("{{TOOLS}}", getRoutingManifest());
    const routingResponse = await callLLM(userMessage, routingPrompt, llmConfig);
    routeStep.durationMs = Date.now() - routeStep.timestamp;
    routeStep.detail = routingResponse.includes("DIRECT_ANSWER") && !routingResponse.match(/TOOL:\s*(\w+)/)
      ? "Direct answer — no tool needed"
      : `→ ${routingResponse.trim()}`;
    yield { type: "step", step: routeStep };
    steps.push(routeStep);

    const toolMatch = routingResponse.match(/TOOL:\s*(\w+)/);
    const isDirect = routingResponse.includes("DIRECT_ANSWER") && !toolMatch;

    if (isDirect || !toolMatch) {
      // Direct answer path
      const directStep: PipelineStep = { stage: "direct", label: "Direct Answer", icon: "💬", detail: "Generating response...", timestamp: Date.now() };
      yield { type: "step", step: directStep };

      const synthStep: PipelineStep = { stage: "synthesizing", label: "Synthesizing", icon: "✨", detail: "Composing answer...", timestamp: Date.now() };
      yield { type: "step", step: synthStep };

      let responseText = "";
      for await (const token of streamLLM(userMessage, DIRECT_SYSTEM, llmConfig)) {
        responseText += token;
        yield { type: "token", content: token };
      }

      const doneStep: PipelineStep = { stage: "done", label: "Done", icon: "✅", timestamp: Date.now(), durationMs: Date.now() - startTime, detail: modelName };
      yield { type: "step", step: doneStep };

      yield {
        type: "done",
        result: {
          response: responseText,
          steps: [...steps, directStep, synthStep, doneStep],
          toolUsed: null,
          toolArgs: null,
          toolResult: null,
          model: modelName,
        },
      };
      return;
    }

    const selectedTool = toolMatch[1];
    if (!toolRegistry[selectedTool]) {
      const errStep: PipelineStep = { stage: "error", label: "Error", icon: "❌", detail: `Unknown tool: ${selectedTool}`, timestamp: Date.now() };
      yield { type: "step", step: errStep };
      yield {
        type: "done",
        result: {
          response: `Unknown tool "${selectedTool}". Available: ${Object.keys(toolRegistry).join(", ")}.`,
          steps: [...steps, errStep],
          toolUsed: selectedTool,
          toolArgs: null,
          toolResult: null,
          error: `Unknown tool: ${selectedTool}`,
          model: modelName,
        },
      };
      return;
    }

    // STEP 2: EXTRACTION
    const extractStep: PipelineStep = { stage: "extracting", label: "Extracting Parameters", icon: "🛠️", detail: `Fetching schema for '${selectedTool}'...`, timestamp: Date.now() };
    yield { type: "step", step: extractStep };

    const schemaJson = getToolSchemaAsJson(selectedTool);
    const extractionPrompt = EXTRACTION_SYSTEM.replace("{{SCHEMA}}", schemaJson);
    let extractionResponse = await callLLM(userMessage, extractionPrompt, llmConfig);
    let extractedArgs = safeJsonParse(extractionResponse);

    if (!extractedArgs) {
      extractStep.detail = "Retrying with correction...";
      yield { type: "step", step: extractStep };
      const correctionPrompt = EXTRACTION_CORRECTION.replace("{{SCHEMA}}", schemaJson).replace("{{PREVIOUS}}", extractionResponse);
      extractionResponse = await callLLM(userMessage, correctionPrompt, llmConfig);
      extractedArgs = safeJsonParse(extractionResponse);
    }

    extractStep.durationMs = Date.now() - extractStep.timestamp;
    if (extractedArgs) {
      extractStep.detail = `Extracted: ${JSON.stringify(extractedArgs)}`;
    } else {
      extractStep.label = "Extraction Failed";
      extractStep.icon = "⚠️";
    }
    yield { type: "step", step: extractStep };
    steps.push(extractStep);

    if (!extractedArgs) {
      yield {
        type: "done",
        result: {
          response: `Failed to extract parameters for ${selectedTool}. Please rephrase your request.`,
          steps: [...steps, { stage: "done", label: "Done", icon: "✅", timestamp: Date.now() }],
          toolUsed: selectedTool,
          toolArgs: null,
          toolResult: null,
          error: "JSON extraction failed",
          model: modelName,
        },
      };
      return;
    }

    // STEP 3: EXECUTE
    const execStep: PipelineStep = { stage: "executing", label: "Executing Tool", icon: "⚙️", detail: `Running ${selectedTool}...`, timestamp: Date.now() };
    yield { type: "step", step: execStep };

    const toolResult = await executeTool(selectedTool, extractedArgs);
    execStep.durationMs = Date.now() - execStep.timestamp;
    execStep.detail = toolResult.success ? `Done in ${toolResult.durationMs}ms` : `Failed: ${toolResult.error}`;
    yield { type: "step", step: execStep };
    steps.push(execStep);

    // STEP 4: SYNTHESIZE (streaming)
    const synthStep: PipelineStep = { stage: "synthesizing", label: "Synthesizing", icon: "✨", detail: "Generating response...", timestamp: Date.now() };
    yield { type: "step", step: synthStep };

    const synthesisPrompt = `User asked: ${userMessage}\nTool: ${selectedTool}\nArguments: ${JSON.stringify(extractedArgs)}\nResult: ${JSON.stringify(toolResult.data)}\n\nWrite a clear, helpful response.`;

    let responseText = "";
    for await (const token of streamLLM(synthesisPrompt, SYNTHESIS_SYSTEM, llmConfig)) {
      responseText += token;
      yield { type: "token", content: token };
    }

    synthStep.durationMs = Date.now() - synthStep.timestamp;
    synthStep.label = "Done";
    yield { type: "step", step: synthStep };

    const doneStep: PipelineStep = { stage: "done", label: "Done", icon: "✅", timestamp: Date.now(), durationMs: Date.now() - startTime, detail: modelName };
    yield { type: "step", step: doneStep };

    yield {
      type: "done",
      result: {
        response: responseText,
        steps: [...steps, synthStep, doneStep],
        toolUsed: selectedTool,
        toolArgs: extractedArgs,
        toolResult: toolResult.data,
        model: modelName,
      },
    };
  } catch (err) {
    const errStep: PipelineStep = { stage: "error", label: "Error", icon: "❌", detail: err instanceof Error ? err.message : "Unknown", timestamp: Date.now() };
    yield { type: "step", step: errStep };
    yield {
      type: "done",
      result: {
        response: `Pipeline error: ${err instanceof Error ? err.message : "Unknown"}`,
        steps: [...steps, errStep],
        toolUsed: null,
        toolArgs: null,
        toolResult: null,
        error: err instanceof Error ? err.message : "Unknown",
        model: modelName,
      },
    };
  }
}