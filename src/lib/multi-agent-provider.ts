/**
 * Multi-Agent Plan-and-Execute Provider
 *
 * Sequential executor loop for complex multi-step tasks.
 * Inspired by Plan-and-Solve Prompting (Wang et al., 2023) and GLM multi-agent
 * systems. Designed for 1.5B-7B SLMs on 16GB shared RAM.
 *
 * Architecture:
 *   Phase 1 (Planning):     Small model outputs JSON array of micro-tasks
 *   Phase 2 (Execution):    For each step: extract args → execute tool → compress result
 *   Phase 3 (Synthesis):    Combine all compressed results → final streamed answer
 *
 * Memory protection:
 *   - Each execution step receives a rolling "State Summary" (max 300 chars)
 *     instead of the full raw output of previous steps
 *   - This prevents context window overflow on 4096-token SLMs
 *   - Fatal errors halt the loop immediately
 *
 * SSE events:
 *   event: debug  — per-step debug info (compatible with existing DebugPanel)
 *   event: plan   — the parsed plan array
 *   event: token  — streamed synthesis tokens
 *   event: done   — final response + plan + all step results
 */

import { chat, chatStream } from "./ollama";
import {
  tools,
  getToolSchemaJSON,
  runTool,
  toolNames,
} from "./tools";
import {
  PLANNER_SYS,
  EXECUTOR_SYS,
  EXECUTOR_FIX_SYS,
  SYNTHESIZER_SYS,
} from "./prompts";
import { z } from "zod";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface PlanStep {
  step: number;
  tool: string;
  intent: string;
}

export interface MultiAgentDebugStep {
  step: string;
  systemPrompt: string;
  userPrompt: string;
  rawOutput: string;
  parsed?: unknown;
  durationMs: number;
  error?: string;
}

export interface MultiAgentEvent {
  type: "debug" | "token" | "done" | "plan";
  debug?: MultiAgentDebugStep;
  token?: string;
  plan?: PlanStep[];
  result?: {
    response: string;
    plan: PlanStep[];
    steps: MultiAgentDebugStep[];
    error?: string;
  };
}

// ─── Plan Schema (Zod validation for 1.5B model output) ─────────────────────

const PlanStepSchema = z.object({
  step: z.number().int().min(1),
  tool: z.string().min(1),
  intent: z.string().min(1),
});

const PlanArraySchema = z.array(PlanStepSchema).min(1).max(8);

// ─── State Summary Compression ──────────────────────────────────────────────
// Compresses tool results into a brief summary for context passing.
// Max 300 chars to protect small model context windows.

const MAX_STATE_SUMMARY = 300;

function compressResult(
  stepNum: number,
  toolName: string,
  result: { ok: boolean; data: unknown; error?: string }
): string {
  if (!result.ok) {
    return `Step ${stepNum} (${toolName}): FAILED - ${result.error?.slice(0, 100) || "unknown error"}`;
  }
  const jsonStr = JSON.stringify(result.data);
  if (jsonStr.length <= MAX_STATE_SUMMARY - 40) {
    return `Step ${stepNum} (${toolName}): ${jsonStr}`;
  }
  // Try to extract key info for arrays
  const data = result.data as Record<string, unknown>;
  if (data.results && Array.isArray(data.results)) {
    const count = (data.results as unknown[]).length;
    const preview = JSON.stringify(data.results[0]).slice(0, 150);
    return `Step ${stepNum} (${toolName}): ${count} results. First: ${preview}...`;
  }
  if (data.content) {
    return `Step ${stepNum} (${toolName}): ${String(data.content).slice(0, MAX_STATE_SUMMARY - 50)}`;
  }
  if (data.markdown) {
    return `Step ${stepNum} (${toolName}): ${String(data.markdown).slice(0, MAX_STATE_SUMMARY - 50)}`;
  }
  return `Step ${stepNum} (${toolName}): ${jsonStr.slice(0, MAX_STATE_SUMMARY - 30)}...`;
}

// ─── JSON Parsers ───────────────────────────────────────────────────────────

function parseJSONArray(text: string): PlanStep[] | null {
  // Strategy 1: Direct parse
  try {
    const p = JSON.parse(text.trim());
    if (Array.isArray(p)) {
      const result = PlanArraySchema.safeParse(p);
      if (result.success) return result.data;
    }
  } catch {
    /* continue */
  }

  // Strategy 2: Extract from ```json ... ``` block
  const codeBlock = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (codeBlock) {
    try {
      const p = JSON.parse(codeBlock[1].trim());
      if (Array.isArray(p)) {
        const result = PlanArraySchema.safeParse(p);
        if (result.success) return result.data;
      }
    } catch {
      /* continue */
    }
  }

  // Strategy 3: Bracket matching for the array
  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "[") {
      if (depth === 0) start = i;
      depth++;
    } else if (text[i] === "]") {
      depth--;
      if (depth === 0 && start >= 0) {
        try {
          const p = JSON.parse(text.slice(start, i + 1));
          if (Array.isArray(p)) {
            const result = PlanArraySchema.safeParse(p);
            if (result.success) return result.data;
          }
        } catch {
          start = -1;
        }
      }
    }
  }

  return null;
}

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

// ─── Argument Normalization ─────────────────────────────────────────────────
// Defense-in-depth: SLMs frequently wrap args in {"tool":...,"parameters":{...}}

function normalizeArgs(
  parsed: Record<string, unknown>
): Record<string, unknown> {
  const wrapperKeys = [
    "tool", "name", "function", "parameters", "arguments", "args", "input",
  ];
  const hasWrapperKey = Object.keys(parsed).some((k) => wrapperKeys.includes(k));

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

// ─── isFatalObservation ─────────────────────────────────────────────────────
// Halt the execution loop on unrecoverable errors.

function isFatalObservation(result: { ok: boolean; error?: string }): boolean {
  if (result.ok) return false;
  const msg = (result.error || "").toLowerCase();
  const fatalPatterns = [
    "path traversal",
    "permission denied",
    "enoent",
    "not a file",
    "binary file",
    "encrypted",
  ];
  return fatalPatterns.some((p) => msg.includes(p));
}

// ─── Multi-Agent Pipeline ───────────────────────────────────────────────────

export async function* runMultiAgentPipeline(
  baseUrl: string,
  model: string,
  userMessage: string
): AsyncGenerator<MultiAgentEvent> {
  const steps: MultiAgentDebugStep[] = [];
  const t0 = Date.now();

  console.log("\n========================================");
  console.log("[MULTI-AGENT] START", { model, message: userMessage });
  console.log("========================================\n");

  try {
    // ── Phase 1: Planning ──────────────────────────────────────────────
    console.log("[MULTI-AGENT] Phase 1: PLANNING");
    const planT = Date.now();
    const planRaw = await chat(baseUrl, model, PLANNER_SYS, userMessage, {
      temperature: 0.0,
      numPredict: 512,
    });
    const planMs = Date.now() - planT;

    let plan = parseJSONArray(planRaw);

    // Retry with correction prompt if plan parse failed
    if (!plan) {
      console.log("[MULTI-AGENT] Plan parse failed, retrying...");
      const fixPrompt = `Your previous output was not a valid JSON array.
Output ONLY: [{"step":1,"tool":"tool_name","intent":"description"},...]

Available tools: ${toolNames.join(", ")}

Your broken output:
${planRaw.slice(0, 300)}

Fix it. Output ONLY the JSON array:`;
      const fixRaw = await chat(
        baseUrl,
        model,
        "Output ONLY a valid JSON array of objects.",
        fixPrompt,
        { temperature: 0.0, numPredict: 512 }
      );
      plan = parseJSONArray(fixRaw);
    }

    if (!plan) {
      console.log("[MULTI-AGENT] Planning failed completely");
      yield {
        type: "done",
        result: {
          response: `Failed to create an execution plan after 2 attempts.\n\nRaw output:\n\`\`\`\n${planRaw.slice(0, 300)}\n\`\`\``,
          plan: [],
          steps,
          error: "Planning failed — model could not produce valid JSON",
        },
      };
      return;
    }

    console.log("[MULTI-AGENT]   plan:", JSON.stringify(plan));
    console.log("[MULTI-AGENT]   took:", planMs, "ms", `(${plan.length} steps)`);

    const planDebug: MultiAgentDebugStep = {
      step: "planning",
      systemPrompt: PLANNER_SYS,
      userPrompt: userMessage,
      rawOutput: planRaw,
      parsed: plan,
      durationMs: planMs,
    };
    steps.push(planDebug);
    yield { type: "debug", debug: planDebug };
    yield { type: "plan", plan };

    // ── Phase 2: Sequential Execution ──────────────────────────────────
    console.log("\n[MULTI-AGENT] Phase 2: EXECUTION");
    let stateSummary = "No previous results.";
    const stepResults: string[] = [];

    for (const planStep of plan) {
      const { step: stepNum, tool: toolName, intent } = planStep;

      // Validate tool exists
      if (!tools[toolName]) {
        console.log(
          `[MULTI-AGENT]   Step ${stepNum}: Unknown tool "${toolName}", skipping`
        );
        const summary = compressResult(stepNum, toolName, {
          ok: false,
          data: null,
          error: `Unknown tool: ${toolName}. Available: ${toolNames.join(", ")}`,
        });
        stateSummary = summary;
        stepResults.push(summary);
        steps.push({
          step: `exec_step_${stepNum}`,
          systemPrompt: "",
          userPrompt: intent,
          rawOutput: `Skipped: unknown tool "${toolName}"`,
          durationMs: 0,
          error: `Unknown tool: ${toolName}`,
        });
        yield {
          type: "debug",
          debug: {
            step: `exec_step_${stepNum}`,
            systemPrompt: "",
            userPrompt: intent,
            rawOutput: `Skipped: unknown tool "${toolName}"`,
            durationMs: 0,
            error: `Unknown tool: ${toolName}`,
          },
        };
        continue;
      }

      console.log(
        `[MULTI-AGENT]   Step ${stepNum}: ${toolName} — ${intent}`
      );

      // Get tool schema (JIT injection)
      const schemaJSON = getToolSchemaJSON(toolName);

      // Extract arguments using the executor prompt
      const extractT = Date.now();
      const extractSys = EXECUTOR_SYS
        .replace("{{TOOL_NAME}}", toolName)
        .replace("{{SCHEMA}}", schemaJSON)
        .replace("{{CONTEXT}}", stateSummary)
        .replace("{{INTENT}}", intent);

      let extractRaw = await chat(
        baseUrl,
        model,
        extractSys,
        intent,
        { temperature: 0.0, numPredict: 256 }
      );

      let args = parseJSON(extractRaw);

      // Retry with correction prompt
      if (!args) {
        console.log(
          `[MULTI-AGENT]   Step ${stepNum}: extraction failed, retrying...`
        );
        const fixSys = EXECUTOR_FIX_SYS
          .replace("{{SCHEMA}}", schemaJSON)
          .replace("{{PREVIOUS}}", extractRaw);
        extractRaw = await chat(
          baseUrl,
          model,
          fixSys,
          intent,
          { temperature: 0.0, numPredict: 256 }
        );
        args = parseJSON(extractRaw);
      }

      if (args) {
        args = normalizeArgs(args);
      }

      const extractMs = Date.now() - extractT;

      // Execute the tool
      const toolT = Date.now();
      let toolResult;
      if (args) {
        toolResult = await runTool(toolName, args);
      } else {
        toolResult = {
          ok: false as const,
          data: null,
          error: `Failed to extract arguments. Raw: ${extractRaw.slice(0, 100)}`,
        };
      }
      const toolMs = Date.now() - toolT;

      const totalStepMs = extractMs + toolMs;
      console.log(
        `[MULTI-AGENT]   args:`,
        args ? JSON.stringify(args) : "FAILED"
      );
      console.log(
        `[MULTI-AGENT]   result:`,
        toolResult.ok ? "OK" : `FAILED: ${toolResult.error}`
      );
      console.log(`[MULTI-AGENT]   took:`, totalStepMs, "ms");

      // Compress state for next step
      const summary = compressResult(stepNum, toolName, toolResult);
      stateSummary = summary;
      stepResults.push(summary);

      const execDebug: MultiAgentDebugStep = {
        step: `exec_step_${stepNum}`,
        systemPrompt: extractSys,
        userPrompt: intent,
        rawOutput: extractRaw,
        parsed: args,
        durationMs: totalStepMs,
        error: toolResult.ok ? undefined : toolResult.error,
      };
      steps.push(execDebug);
      yield { type: "debug", debug: execDebug };

      // Fatal error → halt loop
      if (isFatalObservation(toolResult)) {
        console.log(
          `[MULTI-AGENT]   FATAL error at step ${stepNum}, halting loop`
        );
        break;
      }
    }

    // ── Phase 3: Synthesis ─────────────────────────────────────────────
    console.log("\n[MULTI-AGENT] Phase 3: SYNTHESIS");

    const synthPrompt = `User asked: ${userMessage}

Execution plan (${plan.length} steps):
${plan.map((s) => `Step ${s.step}: ${s.tool} - ${s.intent}`).join("\n")}

Results:
${stepResults.join("\n\n")}

Write a clear, comprehensive response based on these results. Be concise.`;

    console.log("[MULTI-AGENT]   prompt length:", synthPrompt.length);

    const synthT = Date.now();
    let response = "";
    for await (const tok of chatStream(
      baseUrl,
      model,
      SYNTHESIZER_SYS,
      synthPrompt,
      { numPredict: 1024 }
    )) {
      response += tok;
      yield { type: "token", token: tok };
    }
    const synthMs = Date.now() - synthT;

    console.log("[MULTI-AGENT]   response:", response.slice(0, 200));
    console.log("[MULTI-AGENT]   took:", synthMs, "ms");

    const synthDebug: MultiAgentDebugStep = {
      step: "synthesis",
      systemPrompt: SYNTHESIZER_SYS,
      userPrompt: synthPrompt,
      rawOutput: response,
      durationMs: synthMs,
    };
    steps.push(synthDebug);
    yield { type: "debug", debug: synthDebug };

    const totalMs = Date.now() - t0;
    console.log("\n========================================");
    console.log("[MULTI-AGENT] COMPLETE", {
      steps: plan.length,
      totalMs,
    });
    console.log("========================================\n");

    yield {
      type: "done",
      result: { response, plan, steps },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[MULTI-AGENT] FATAL:", msg);
    yield {
      type: "done",
      result: {
        response: `Multi-agent pipeline error: ${msg}`,
        plan: [],
        steps,
        error: msg,
      },
    };
  }
}