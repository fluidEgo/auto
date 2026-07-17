/**
 * Myth Pipeline — ReAct Loop with Legacy Fallback
 *
 * Two execution paths:
 *   1. NATIVE (preferred): Single /v1/chat/completions call with tools array.
 *      The model emits tool_calls natively. ReAct loop executes tools
 *      and feeds results back until the model produces a final answer.
 *   2. LEGACY (fallback): Original 4-step pipeline (Route → Extract → Execute → Synthesize)
 *      for models that don't support native tool calling. Triggered automatically
 *      when /v1/ returns 404 or the model never emits tool_calls.
 *
 * Phase 2 additions:
 *   - Schema string-matching guardrail (rejects placeholder-bleed args)
 *   - ReAct self-reflection via the model's own tool/no-tool decision
 *   - Max 5 iterations to prevent infinite loops
 */

import { chat, chatStream, chatCompletion, chatStreamMessages } from "./ollama";
import type { V1Message } from "./ollama";
import { mcpClient } from "./mcp-client"; // NEW: Using the MCP client
import {
  REACT_SYS,
  ROUTE_SYS,
  EXTRACT_SYS,
  EXTRACT_FIX_SYS,
  SYNTH_SYS,
  DIRECT_SYS,
} from "./prompts";
import { z } from "zod";
import * as crypto from "crypto";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface DebugStep {
  step: string;
  systemPrompt: string;
  userPrompt: string;
  rawOutput: string;
  parsed?: unknown;
  durationMs: number;
  error?: string;
}

export interface PipelineEvent {
  type: "debug" | "token" | "done" | "mediation_required";
  debug?: DebugStep;
  token?: string;
  result?: {
    response: string;
    toolUsed: string | null;
    toolArgs: Record<string, unknown> | null;
    toolResult: unknown;
    debugLog: DebugStep[];
    error?: string;
  };
  // NEW: Added payload for the mediation pause
  payload?: {
    toolName: string;
    args: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    reason?: string;
  };
}

export function getToolDefinitions() {
  const availableTools = mcpClient.getTools();
  return availableTools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters || tool.inputSchema
    }
  }));
}

// ─── Constants ───────────────────────────────────────────────────────────────

const MAX_REACT_ITERATIONS = 5;
const MAX_TOOL_RESULT_CHARS = 3000;
const SIMULATED_STREAM_CHUNK = 8; // chars per simulated token event

// ─── Schema Guardrail (Phase 2) ──────────────────────────────────────────────
// If extracted field values literally match placeholder strings from the
// schema description, replace them with the raw user message. This is a
// deterministic, zero-LLM-call defense against prompt bleed — especially
// effective for single-field tools like web_search where the model
// copies the description verbatim.

function schemaGuardrail(
  toolName: string,
  args: Record<string, unknown>,
  userMessage: string
): Record<string, unknown> {
  // NEW: Fetch tools dynamically from the MCP client
  const availableTools = mcpClient.getTools();
  const tool = availableTools.find((t) => t.name === toolName);
  if (!tool) return args;

  // Support both Zod shape and standard parameter properties from MCP
  const shape = (tool.parameters?.shape || tool.inputSchema?.shape) as Record<string, any>;
  if (!shape) return args;
  const fixed = { ...args };

  for (const [key, val] of Object.entries(shape)) {
    const desc =
      ((val as unknown as z.ZodString).description as string) || "";
    const argVal = String(fixed[key] || "").trim();

    if (!desc || !argVal) continue;

    // Exact match: arg value IS the description
    if (argVal.toLowerCase() === desc.toLowerCase()) {
      console.log(
        `[GUARDRAIL] ${toolName}.${key}: bled description "${desc.slice(0, 40)}" → replacing with user message`
      );
      fixed[key] = userMessage;
      continue;
    }

    // High-overlap heuristic: ≥3 words from description appear in arg
    const descWords = desc
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 3);
    const argWords = new Set(
      argVal
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 3)
    );
    const overlap = descWords.filter((w) => argWords.has(w)).length;
    if (overlap >= 3 && descWords.length >= 4) {
      console.log(
        `[GUARDRAIL] ${toolName}.${key}: high word overlap (${overlap}/${descWords.length}) → replacing with user message`
      );
      fixed[key] = userMessage;
    }
  }

  return fixed;
}

// ─── Result Truncation ───────────────────────────────────────────────────────

function truncateResult(data: unknown): unknown {
  const json = JSON.stringify(data);
  if (json.length <= MAX_TOOL_RESULT_CHARS) return data;
  try {
    const parsed = JSON.parse(json);
    if (Array.isArray(parsed) && parsed.length > 3) {
      const truncated = parsed.slice(0, 3);
      truncated.push(`... (${parsed.length - 3} more items truncated)`);
      return truncated;
    }
  } catch {
    /* not valid JSON after truncation, fall through */
  }
  return json.slice(0, MAX_TOOL_RESULT_CHARS) + "... [truncated]";
}

// ═══════════════════════════════════════════════════════════════════════════
// REACT PIPELINE (Native Tool Calling)
// ═══════════════════════════════════════════════════════════════════════════

async function* runReactLoop(
  baseUrl: string,
  model: string,
  userMessage: string
): AsyncGenerator<PipelineEvent> {
  const debugLog: DebugStep[] = [];
  const t0 = Date.now();
  const toolDefs = getToolDefinitions();

  console.log("\n========================================");
  console.log("[REACT] START", { model, message: userMessage });
  console.log("[REACT] mode: native tool calling (/v1/)");
  console.log("========================================\n");

  // Build initial message history
  const messages: V1Message[] = [
    { role: "system", content: REACT_SYS },
    { role: "user", content: userMessage },
  ];

  let lastToolUsed: string | null = null;
  let lastToolArgs: Record<string, unknown> | null = null;
  let lastToolResult: unknown = null;

  for (let iteration = 1; iteration <= MAX_REACT_ITERATIONS; iteration++) {
    console.log(`[REACT] ── Iteration ${iteration} ──`);

    const iterT = Date.now();

    // Call LLM with tools (non-streaming to detect tool_calls)
    const response = await chatCompletion(baseUrl, model, messages, {
      tools: toolDefs,
      temperature: 0.0,
      numPredict: 1024,
    });

    const iterMs = Date.now() - iterT;

    // Append assistant message to history
    const assistantMsg: V1Message = {
      role: "assistant",
      content: response.content,
      tool_calls: response.toolCalls ? response.toolCalls : undefined,
    };
    messages.push(assistantMsg);

    // ── Debug: log what the model decided ──
    const debugInfo: DebugStep = {
      step: `react_iter_${iteration}`,
      systemPrompt: REACT_SYS,
      userPrompt: `iteration ${iteration}`,
      rawOutput: response.toolCalls
        ? JSON.stringify(response.toolCalls.map((tc) => tc.function.name))
        : (response.content || "").slice(0, 200),
      parsed: response.toolCalls
        ? response.toolCalls.map((tc) => ({
            tool: tc.function.name,
            args: tc.function.arguments,
          }))
        : null,
      durationMs: iterMs,
    };
    debugLog.push(debugInfo);
    yield { type: "debug", debug: debugInfo };

    // ── Branch: Tool Calls ──
    if (response.toolCalls && response.toolCalls.length > 0) {
      for (const toolCall of response.toolCalls) {
        const { name: toolName, arguments: argsStr } = toolCall.function;

        // Parse arguments
        let args: Record<string, unknown> | null = null;
        try {
          args = JSON.parse(argsStr);
        } catch {
          console.log(
            `[REACT]   Failed to parse args for ${toolName}: ${argsStr.slice(0, 100)}`
          );
        }

        // Schema guardrail: replace bled descriptions with user message
        if (args) {
          args = schemaGuardrail(toolName, args, userMessage);
        }

        // Execute tool
        // Execute tool via NitroStack MCP Client
        const execT = Date.now();
        const idempotencyKey = crypto.randomUUID(); // Ensures the frontend doesn't double-charge on retry
        
        const result = await mcpClient.callTool({
          name: toolName,
          arguments: args || {},
          metadata: {
            sessionId: "current-user-session",
            idempotencyKey
          }
        });
        
        const execMs = Date.now() - execT;

        // 🚨 TASK 3.1: THE INTERCEPTION GATE 🚨
        if (result.status === 'requires_mediation') {
          console.log(`[REACT] Mediation required for ${toolName}`);
          yield {
            type: "mediation_required",
            payload: {
              toolName,
              args: args || {},
              metadata: result.metadata,
              reason: result.reason || "High risk operation requires user approval"
            }
          };
          return; // 🛑 PAUSE THE PIPELINE. Frontend takes over here.
        }

        // Handle success/failure states using the new MCP payload structure
        const isSuccess = result.status === 'success';
        const toolData = isSuccess ? result.data : null;
        const toolError = !isSuccess ? result.error : undefined;
        
        // Feed into your existing truncation engine
        const truncated = isSuccess ? truncateResult(toolData) : null;
        const toolOutput = JSON.stringify(
          isSuccess ? truncated : { error: toolError || "Tool execution failed" }
        );

        console.log(
          `[REACT]   ${toolName}(${args ? JSON.stringify(args) : "PARSE_FAILED"}) → ${isSuccess ? "OK" : "FAILED"} (${execMs}ms)`
        );

        // Append tool result to message history
        messages.push({
          role: "tool",
          content: toolOutput,
          tool_call_id: toolCall.id,
        });

        // Track last tool for the done event
        lastToolUsed = toolName;
        lastToolArgs = args;
        lastToolResult = truncated;
      }

      // Continue loop — model will see tool results and decide next action
      continue;
    }

    // ── Branch: Final Answer (no tool_calls) ──
    const finalText = response.content || "";

    // Stream the final answer via simulated chunks
    // (We already have the full text from the non-streaming call)
    console.log(`[REACT] Final answer (${finalText.length} chars)`);
    for (let i = 0; i < finalText.length; i += SIMULATED_STREAM_CHUNK) {
      yield {
        type: "token",
        token: finalText.slice(i, i + SIMULATED_STREAM_CHUNK),
      };
    }

    const totalMs = Date.now() - t0;
    console.log("\n========================================");
    console.log("[REACT] COMPLETE", {
      iterations: iteration,
      toolUsed: lastToolUsed,
      totalMs,
    });
    console.log("========================================\n");

    yield {
      type: "done",
      result: {
        response: finalText,
        toolUsed: lastToolUsed,
        toolArgs: lastToolArgs,
        toolResult: lastToolResult,
        debugLog,
      },
    };
    return;
  }

  // ── Max iterations reached ──
  console.log("[REACT] Max iterations reached, synthesizing...");

  // Build a synthesis prompt from the conversation history
  const synthMessages: V1Message[] = [
    {
      role: "system",
      content: `You are Myth. Based on the tool results below, write a final answer. Report data exactly as returned. Do NOT calculate or infer.`,
    },
    {
      role: "user",
      content: `Original question: ${userMessage}\n\nTool results from ${MAX_REACT_ITERATIONS} iterations are in the conversation above. Provide a concise final answer.`,
    },
  ];

  let response = "";
  for await (const tok of chatStreamMessages(
    baseUrl,
    model,
    synthMessages,
    { numPredict: 1024 }
  )) {
    response += tok;
    yield { type: "token", token: tok };
  }

  const totalMs = Date.now() - t0;
  console.log("[REACT] COMPLETE (max iterations)", { totalMs });

  yield {
    type: "done",
    result: {
      response,
      toolUsed: lastToolUsed,
      toolArgs: lastToolArgs,
      toolResult: lastToolResult,
      debugLog,
    },
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// LEGACY PIPELINE (4-Step Fallback)
// ═══════════════════════════════════════════════════════════════════════════

// ─── Keyword fallback map ─────────────────────────────────────────────────

const KEYWORD_MAP: Array<{ keywords: string[]; tool: string }> = [
  {
    keywords: ["weather", "temperature", "forecast", "rain", "snow", "humid"],
    tool: "get_weather",
  },
  {
    keywords: [
      "search",
      "look up",
      "find",
      "google",
      "latest news",
      "current",
      "who is",
      "what is the latest",
    ],
    tool: "web_search",
  },
  {
    keywords: [
      "calculate",
      "math",
      "compute",
      "how much is",
      "sum of",
      "integral",
      "derivative",
      "fibonacci",
      "prime",
    ],
    tool: "calculate_math",
  },
  {
    keywords: [
      "run code",
      "execute",
      "python",
      "javascript",
      "script",
      "code this",
      "program",
      "function that",
    ],
    tool: "execute_code",
  },
  {
    keywords: [
      "read file",
      "show file",
      "open file",
      "file content",
      "source code",
      "code of",
    ],
    tool: "read_file",
  },
  {
    keywords: [
      "list",
      "directory",
      "folder",
      "files in",
      "ls ",
      "what files",
      "browse",
    ],
    tool: "list_directory",
  },
  {
    keywords: [
      "fetch",
      "scrape",
      "read this url",
      "read this page",
      "open this link",
      "visit",
    ],
    tool: "fetch_url",
  },
  {
    keywords: [
      "search codebase",
      "find in code",
      "grep",
      "where is",
      "which file has",
      "search for function",
      "find where",
    ],
    tool: "search_codebase",
  },
  {
    keywords: [
      "read lines",
      "read chunk",
      "show lines",
      "specific line",
      "line range",
    ],
    tool: "read_file_chunk",
  },
  {
    keywords: [
      "search pdf",
      "query pdf",
      "find in pdf",
      "pdf content",
      "look in pdf",
    ],
    tool: "query_pdf",
  },
  {
    keywords: [
      "markdown from",
      "clean page",
      "get markdown",
      "article from url",
    ],
    tool: "fetch_url_markdown",
  },
];

function keywordFallback(message: string): string | null {
  const lower = message.toLowerCase();
  for (const entry of KEYWORD_MAP) {
    for (const kw of entry.keywords) {
      if (lower.includes(kw)) return entry.tool;
    }
  }
  return null;
}

// ─── JSON Parser (kept for legacy extraction) ──────────────────────────────

function parseJSON(text: string): Record<string, unknown> | null {
  try {
    const p = JSON.parse(text.trim());
    if (p && typeof p === "object" && !Array.isArray(p))
      return p as Record<string, unknown>;
  } catch {
    /* continue */
  }

  const codeBlock = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (codeBlock) {
    try {
      const p = JSON.parse(codeBlock[1].trim());
      if (p && typeof p === "object" && !Array.isArray(p))
        return p as Record<string, unknown>;
    } catch {
      /* continue */
    }
  }

  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (text[i] === "}") {
      depth--;
      if (depth === 0 && start >= 0) {
        try {
          return JSON.parse(text.slice(start, i + 1)) as Record<string, unknown>;
        } catch {
          start = -1;
        }
      }
    }
  }

  return null;
}

// ─── Arg Normalization ────────────────────────────────────────────────────

function normalizeArgs(
  parsed: Record<string, unknown>
): Record<string, unknown> {
  const wrapperKeys = [
    "tool",
    "name",
    "function",
    "parameters",
    "arguments",
    "args",
    "input",
  ];
  const hasWrapperKey = Object.keys(parsed).some((k) =>
    wrapperKeys.includes(k)
  );
  if (!hasWrapperKey) return parsed;

  for (const wrapper of ["parameters", "arguments", "args", "input"]) {
    if (
      wrapper in parsed &&
      typeof parsed[wrapper] === "object" &&
      parsed[wrapper] !== null
    ) {
      return parsed[wrapper] as Record<string, unknown>;
    }
  }

  const argKeys = Object.keys(parsed).filter((k) => !wrapperKeys.includes(k));
  if (argKeys.length > 0) {
    const flat: Record<string, unknown> = {};
    for (const k of argKeys) flat[k] = parsed[k];
    return flat;
  }

  return parsed;
}

// ─── Legacy 4-Step Pipeline ────────────────────────────────────────────────

async function* runLegacyPipeline(
  baseUrl: string,
  model: string,
  userMessage: string
): AsyncGenerator<PipelineEvent> {
  const debugLog: DebugStep[] = [];
  const t0 = Date.now();

  console.log("\n========================================");
  console.log("[LEGACY] START", { model, message: userMessage });
  console.log("[LEGACY] mode: 4-step fallback");
  console.log("========================================\n");

  try {
    // ── STEP 1: ROUTING ──
    console.log("[LEGACY] ── Step 1: ROUTING ──");
    const routeT = Date.now();
    const routeRaw = await chat(baseUrl, model, ROUTE_SYS, userMessage, {
      temperature: 0.0,
      numPredict: 64,
    });
    const routeMs = Date.now() - routeT;

    let toolName: string | null = null;
    let isDirect = false;
    // 1. We need to put this line back!
    const toolMatch = routeRaw.match(/TOOL:\s*(\w+)/);
    const availableTools = mcpClient.getTools();

    // 2. Added ": any" to 't' to satisfy TypeScript's strict mode
    if (toolMatch && availableTools.find((t: any) => t.name === toolMatch[1])) {
      toolName = toolMatch[1];
    } else if (routeRaw.includes("DIRECT_ANSWER") && !toolMatch) {
      isDirect = true;
    }

    if (!toolName && !isDirect) {
      const kw = keywordFallback(userMessage);
      if (kw) {
        console.log("[LEGACY]   keyword fallback:", kw);
        toolName = kw;
      } else {
        isDirect = true;
      }
    }

    const routeDebug: DebugStep = {
      step: "routing",
      systemPrompt: ROUTE_SYS,
      userPrompt: userMessage,
      rawOutput: routeRaw,
      parsed: toolName
        ? { decision: `TOOL: ${toolName}` }
        : { decision: "DIRECT_ANSWER" },
      durationMs: routeMs,
    };

    if (isDirect) {
      debugLog.push(routeDebug);
      yield { type: "debug", debug: routeDebug };
      let response = "";
      for await (const tok of chatStream(
        baseUrl,
        model,
        DIRECT_SYS,
        userMessage,
        { numPredict: 512 }
      )) {
        response += tok;
        yield { type: "token", token: tok };
      }
      yield {
        type: "done",
        result: {
          response,
          toolUsed: null,
          toolArgs: null,
          toolResult: null,
          debugLog,
        },
      };
      return;
    }

    if (!toolName || !mcpClient.getTools().find((t: any) => t.name === toolName)) {
      const fallback = keywordFallback(userMessage);
      if (fallback) toolName = fallback;
      else {
        debugLog.push(routeDebug);
        yield { type: "debug", debug: routeDebug };
        yield {
          type: "done",
          result: {
            response: `Could not determine which tool to use.`,
            toolUsed: null,
            toolArgs: null,
            toolResult: null,
            debugLog,
            error: "Routing failed",
          },
        };
        return;
      }
    }

    debugLog.push(routeDebug);
    yield { type: "debug", debug: routeDebug };
    console.log("[LEGACY]   → TOOL:", toolName);

    // ── STEP 2: EXTRACTION ──
    console.log("[LEGACY] ── Step 2: EXTRACTION ──");
    const availableTools = mcpClient.getTools();
    const tool = availableTools.find((t: any) => t.name === toolName);
    const schemaJSON = JSON.stringify(tool?.parameters || tool?.inputSchema || {});
    const extractSys = EXTRACT_SYS
      .replace("{{TOOL_NAME}}", toolName)
      .replace("{{SCHEMA}}", schemaJSON)
      .replace("{{USER_INPUT}}", userMessage);

    const extractT = Date.now();
    let extractRaw = await chat(
      baseUrl,
      model,
      extractSys,
      userMessage,
      { temperature: 0.0, numPredict: 256 }
    );
    let args = parseJSON(extractRaw);
    let attempts = 1;

    if (!args) {
      const fixSys = EXTRACT_FIX_SYS
        .replace("{{SCHEMA}}", schemaJSON)
        .replace("{{PREVIOUS}}", extractRaw);
      extractRaw = await chat(
        baseUrl,
        model,
        fixSys,
        userMessage,
        { temperature: 0.0, numPredict: 256 }
      );
      args = parseJSON(extractRaw);
      attempts = 2;
    }

   if (!args) {
  const availableTools = mcpClient.getTools();
  const tool = availableTools.find((t: any) => t.name === toolName);
  
  if (!tool) return args;

  // Extract the shape dynamically
  const shape = (tool.parameters?.shape || tool.inputSchema?.shape || {});
  const fields = Object.keys(shape).join(" ");
  // ... continue with your existing logic using 'fields'
      const directPrompt = `Output a JSON object with these fields: ${fields}\n\nTool: ${toolName}\nUser message: ${userMessage}\n\nOutput JSON:`;
      extractRaw = await chat(
        baseUrl,
        model,
        "Output ONLY a JSON object. Nothing else.",
        directPrompt,
        { temperature: 0.0, numPredict: 256 }
      );
      args = parseJSON(extractRaw);
      attempts = 3;
    }

    const extractMs = Date.now() - extractT;
    const extractDebug: DebugStep = {
      step: "extraction",
      systemPrompt: extractSys,
      userPrompt: userMessage,
      rawOutput: extractRaw,
      parsed: args,
      durationMs: extractMs,
      error: args ? undefined : `JSON parse failed after ${attempts} attempts`,
    };
    debugLog.push(extractDebug);
    yield { type: "debug", debug: extractDebug };

    if (!args) {
      yield {
        type: "done",
        result: {
          response: `Failed to extract arguments for "${toolName}".`,
          toolUsed: toolName,
          toolArgs: null,
          toolResult: null,
          debugLog,
          error: "JSON extraction failed",
        },
      };
      return;
    }

    args = normalizeArgs(args);

    // Schema guardrail (also applies in legacy mode)
    args = schemaGuardrail(toolName, args, userMessage);

    // ── STEP 3: EXECUTION ──
    // ── STEP 3: EXECUTION ──
    console.log("[LEGACY] ── Step 3: EXECUTION ──");
    const execT = Date.now();
    const idempotencyKey = crypto.randomUUID();
    
    const toolResult = await mcpClient.callTool({
      name: toolName,
      arguments: args,
      metadata: {
        sessionId: "current-user-session",
        idempotencyKey
      }
    });
    
    const execMs = Date.now() - execT;

    // 🚨 TASK 3.1: THE INTERCEPTION GATE (Legacy) 🚨
    if (toolResult.status === 'requires_mediation') {
      console.log(`[LEGACY] Mediation required for ${toolName}`);
      yield {
        type: "mediation_required",
        payload: {
          toolName,
          args,
          metadata: toolResult.metadata,
          reason: toolResult.reason || "High risk operation requires user approval"
        }
      };
      return; // 🛑 PAUSE THE PIPELINE.
    }

    const isSuccess = toolResult.status === 'success';
    const truncatedData = isSuccess ? truncateResult(toolResult.data) : null;

    const execDebug: DebugStep = {
      step: "execution",
      systemPrompt: "",
      userPrompt: `${toolName}(${JSON.stringify(args)})`,
      rawOutput: JSON.stringify(truncatedData, null, 2),
      parsed: truncatedData,
      durationMs: execMs,
      error: isSuccess ? undefined : toolResult.error,
    };
    debugLog.push(execDebug);
    yield { type: "debug", debug: execDebug };

    // ── STEP 4: SYNTHESIS ──
    console.log("[LEGACY] ── Step 4: SYNTHESIS ──");
    let synthData: string;
    if (!toolResult.ok) {
      synthData = `ERROR: ${toolResult.error || "Tool execution failed"}`;
    } else {
      synthData = JSON.stringify(truncatedData);
    }

    const synthPrompt = `User Query: ${userMessage}
Tool Executed: ${toolName}
Tool Result: ${synthData}

${toolResult.ok
        ? "Synthesize the final response now:"
        : "The tool failed. Explain the error to the user."
      }`;

    let response = "";
    for await (const tok of chatStream(
      baseUrl,
      model,
      SYNTH_SYS,
      synthPrompt,
      { numPredict: 512 }
    )) {
      response += tok;
      yield { type: "token", token: tok };
    }

    const totalMs = Date.now() - t0;
    console.log("[LEGACY] COMPLETE", { tool: toolName, totalMs });

    yield {
      type: "done",
      result: {
        response,
        toolUsed: toolName,
        toolArgs: args,
        toolResult: truncatedData,
        debugLog,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[LEGACY] FATAL:", msg);
    yield {
      type: "done",
      result: {
        response: `Pipeline error: ${msg}`,
        toolUsed: null,
        toolArgs: null,
        toolResult: null,
        debugLog,
        error: msg,
      },
    };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// UNIFIED ENTRY POINT
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Main pipeline entry. Automatically selects:
 *   1. Native ReAct loop via /v1/chat/completions (preferred)
 *   2. Legacy 4-step pipeline if /v1/ is unavailable or model doesn't use tools
 */
export async function* runPipeline(
  baseUrl: string,
  model: string,
  userMessage: string
): AsyncGenerator<PipelineEvent> {
  // Attempt native tool calling via /v1/
  const toolDefs = getToolDefinitions();
  const probeMessages: V1Message[] = [
    { role: "system", content: REACT_SYS },
    { role: "user", content: userMessage },
  ];

  try {
    const probe = await chatCompletion(baseUrl, model, probeMessages, {
      tools: toolDefs,
      temperature: 0.0,
      numPredict: 1024,
    });

    // /v1/ endpoint not available → legacy
    if (probe.unsupported) {
      console.log("[PIPELINE] /v1/ unavailable, using legacy pipeline");
      yield* runLegacyPipeline(baseUrl, model, userMessage);
      return;
    }

    // Model returned tool_calls → full ReAct loop
    if (probe.toolCalls && probe.toolCalls.length > 0) {
      console.log(
        "[PIPELINE] Native tool calling detected, using ReAct loop"
      );
      // Re-run from scratch in the ReAct loop (it rebuilds message history)
      yield* runReactLoop(baseUrl, model, userMessage);
      return;
    }

    // Model returned text (no tool_calls) — this is a direct answer
    if (probe.content) {
      const debugLog: DebugStep[] = [
        {
          step: "react_direct",
          systemPrompt: REACT_SYS,
          userPrompt: userMessage,
          rawOutput: probe.content.slice(0, 200),
          durationMs: 0,
        },
      ];

      // Stream the response
      const text = probe.content;
      for (let i = 0; i < text.length; i += SIMULATED_STREAM_CHUNK) {
        yield {
          type: "token",
          token: text.slice(i, i + SIMULATED_STREAM_CHUNK),
        };
      }

      yield {
        type: "done",
        result: {
          response: text,
          toolUsed: null,
          toolArgs: null,
          toolResult: null,
          debugLog,
        },
      };
      return;
    }

    // Empty response — fall back to legacy
    console.log("[PIPELINE] Empty /v1/ response, falling back to legacy");
    yield* runLegacyPipeline(baseUrl, model, userMessage);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[PIPELINE] Native attempt failed, falling back:", msg);
    yield* runLegacyPipeline(baseUrl, model, userMessage);
  }
}
