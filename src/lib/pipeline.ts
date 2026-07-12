/**
 * Agent Pipeline — 4-Step State Machine (Tool-RAG)
 *
 * 1. ROUTE      — Classify intent → TOOL:<name> or DIRECT_ANSWER
 * 2. EXTRACT    — JIT inject selected tool's schema → JSON arguments
 * 3. EXECUTE    — Run tool → structured result
 * 4. SYNTHESIZE — Tool output → human-readable response (streamed)
 *
 * Every step logs to console with [PIPELINE] prefix and yields
 * debug events (raw prompts + raw LLM output) for the UI.
 */

import { chat, chatStream } from "./ollama";
import {
  tools,
  getToolListForRouting,
  getToolSchemaJSON,
  runTool,
} from "./tools";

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
  type: "debug" | "token" | "done";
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
}

// ─── Minimal Prompts (<100 tokens each) ──────────────────────────────────────

const ROUTE_SYS = `You are a classifier. Given the user message, decide:
- If it needs a tool, output EXACTLY: TOOL: <tool_name>
- If you can answer directly, output EXACTLY: DIRECT_ANSWER

Available tools:
{{TOOLS}}

Output ONLY "TOOL: <name>" or "DIRECT_ANSWER". Nothing else.`;

const EXTRACT_SYS = `Extract JSON arguments for a tool call. Output ONLY valid JSON. No explanation, no markdown.

{{SCHEMA}}`;

const EXTRACT_FIX_SYS = `Your previous JSON was invalid. Fix it. Output ONLY valid JSON.

{{SCHEMA}}

Your previous (broken) output: {{PREVIOUS}}`;

const SYNTH_SYS = `You received a tool result. Write a clear, helpful response. Be concise. Use markdown formatting.`;

const DIRECT_SYS = `You are a helpful AI assistant. Answer concisely. You have tools (weather, search, calculator) — suggest them if relevant.`;

// ─── JSON Parser ─────────────────────────────────────────────────────────────

function parseJSON(text: string): Record<string, unknown> | null {
  // Direct
  try {
    const p = JSON.parse(text);
    if (p && typeof p === "object" && !Array.isArray(p))
      return p as Record<string, unknown>;
  } catch {
    /* continue */
  }
  // Code block
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (m) {
    try {
      const p = JSON.parse(m[1].trim());
      if (p && typeof p === "object" && !Array.isArray(p))
        return p as Record<string, unknown>;
    } catch {
      /* continue */
    }
  }
  // Brace matching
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

// ─── Pipeline ────────────────────────────────────────────────────────────────

export async function* runPipeline(
  baseUrl: string,
  model: string,
  userMessage: string
): AsyncGenerator<PipelineEvent> {
  const debugLog: DebugStep[] = [];
  const t0 = Date.now();

  console.log("\n========================================");
  console.log("[PIPELINE] START", { model, message: userMessage });
  console.log("========================================\n");

  try {
    // ── STEP 1: ROUTING ────────────────────────────────────────────────────
    console.log("[PIPELINE] ── Step 1: ROUTING ──");
    const routeSys = ROUTE_SYS.replace("{{TOOLS}}", getToolListForRouting());
    console.log("[PIPELINE]   system:", routeSys);
    console.log("[PIPELINE]   user:", userMessage);

    const routeT = Date.now();
    const routeRaw = await chat(baseUrl, model, routeSys, userMessage);
    const routeMs = Date.now() - routeT;

    console.log("[PIPELINE]   raw output:", JSON.stringify(routeRaw));
    console.log("[PIPELINE]   took:", routeMs, "ms");

    const routeDebug: DebugStep = {
      step: "routing",
      systemPrompt: routeSys,
      userPrompt: userMessage,
      rawOutput: routeRaw,
      durationMs: routeMs,
    };

    const toolMatch = routeRaw.match(/TOOL:\s*(\w+)/);
    const isDirect = routeRaw.includes("DIRECT_ANSWER") && !toolMatch;

    if (isDirect || !toolMatch) {
      console.log("[PIPELINE]   → DIRECT_ANSWER");
      routeDebug.parsed = { decision: "DIRECT_ANSWER" };
      debugLog.push(routeDebug);
      yield { type: "debug", debug: routeDebug };

      // Direct answer — stream synthesis
      console.log("[PIPELINE] ── Direct Answer ──");
      const synthSys = DIRECT_SYS;
      console.log("[PIPELINE]   system:", synthSys);
      const synthT = Date.now();
      let response = "";
      for await (const tok of chatStream(
        baseUrl,
        model,
        synthSys,
        userMessage,
        { numPredict: 512 }
      )) {
        response += tok;
        yield { type: "token", token: tok };
      }
      const synthMs = Date.now() - synthT;
      console.log("[PIPELINE]   response:", response.slice(0, 200));
      console.log("[PIPELINE]   took:", synthMs, "ms");

      debugLog.push({
        step: "direct_synthesis",
        systemPrompt: synthSys,
        userPrompt: userMessage,
        rawOutput: response,
        durationMs: synthMs,
      });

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
      console.log("[PIPELINE] END (direct)\n");
      return;
    }

    const toolName = toolMatch[1];
    routeDebug.parsed = { decision: `TOOL: ${toolName}` };
    debugLog.push(routeDebug);
    yield { type: "debug", debug: routeDebug };

    if (!tools[toolName]) {
      console.log("[PIPELINE]   ERROR: unknown tool:", toolName);
      yield {
        type: "done",
        result: {
          response: `Model picked unknown tool "${toolName}". Available: ${Object.keys(tools).join(", ")}`,
          toolUsed: toolName,
          toolArgs: null,
          toolResult: null,
          debugLog,
          error: `Unknown tool: ${toolName}`,
        },
      };
      return;
    }

    console.log("[PIPELINE]   → TOOL:", toolName);

    // ── STEP 2: EXTRACTION ─────────────────────────────────────────────────
    console.log("\n[PIPELINE] ── Step 2: EXTRACTION ──");
    const schemaJSON = getToolSchemaJSON(toolName);
    const extractSys = EXTRACT_SYS.replace("{{SCHEMA}}", schemaJSON);
    console.log("[PIPELINE]   system:", extractSys);
    console.log("[PIPELINE]   user:", userMessage);

    const extractT = Date.now();
    let extractRaw = await chat(baseUrl, model, extractSys, userMessage);
    let args = parseJSON(extractRaw);
    let attempts = 1;

    if (!args) {
      console.log("[PIPELINE]   first attempt failed, retrying with correction...");
      const fixSys = EXTRACT_FIX_SYS
        .replace("{{SCHEMA}}", schemaJSON)
        .replace("{{PREVIOUS}}", extractRaw);
      extractRaw = await chat(baseUrl, model, fixSys, userMessage);
      args = parseJSON(extractRaw);
      attempts = 2;
    }

    const extractMs = Date.now() - extractT;
    console.log("[PIPELINE]   raw output:", JSON.stringify(extractRaw));
    console.log("[PIPELINE]   parsed args:", args ? JSON.stringify(args) : "FAILED");
    console.log("[PIPELINE]   took:", extractMs, "ms", `(${attempts} attempt(s))`);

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
      console.log("[PIPELINE]   ABORT: extraction failed");
      yield {
        type: "done",
        result: {
          response: `Extraction failed for "${toolName}" after ${attempts} attempt(s).\n\nRaw LLM output:\n\`\`\`\n${extractRaw.slice(0, 300)}\n\`\`\``,
          toolUsed: toolName,
          toolArgs: null,
          toolResult: null,
          debugLog,
          error: "JSON extraction failed",
        },
      };
      return;
    }

    // ── STEP 3: EXECUTION ──────────────────────────────────────────────────
    console.log("\n[PIPELINE] ── Step 3: EXECUTION ──");
    console.log("[PIPELINE]   tool:", toolName);
    console.log("[PIPELINE]   args:", JSON.stringify(args));

    const execT = Date.now();
    const toolResult = await runTool(toolName, args);
    const execMs = Date.now() - execT;

    console.log("[PIPELINE]   result:", JSON.stringify(toolResult));
    console.log("[PIPELINE]   took:", execMs, "ms");

    const execDebug: DebugStep = {
      step: "execution",
      systemPrompt: "",
      userPrompt: `${toolName}(${JSON.stringify(args)})`,
      rawOutput: JSON.stringify(toolResult, null, 2),
      parsed: toolResult,
      durationMs: execMs,
      error: toolResult.ok ? undefined : toolResult.error,
    };
    debugLog.push(execDebug);
    yield { type: "debug", debug: execDebug };

    // ── STEP 4: SYNTHESIS ──────────────────────────────────────────────────
    console.log("\n[PIPELINE] ── Step 4: SYNTHESIS ──");
    const synthPrompt = `User asked: ${userMessage}\nTool: ${toolName}\nArguments: ${JSON.stringify(args)}\nResult: ${JSON.stringify(toolResult.data)}\n\nWrite a clear response.`;
    console.log("[PIPELINE]   system:", SYNTH_SYS);
    console.log("[PIPELINE]   user:", synthPrompt.slice(0, 300));

    const synthT = Date.now();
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
    const synthMs = Date.now() - synthT;

    console.log("[PIPELINE]   response:", response.slice(0, 200));
    console.log("[PIPELINE]   took:", synthMs, "ms");

    const synthDebug: DebugStep = {
      step: "synthesis",
      systemPrompt: SYNTH_SYS,
      userPrompt: synthPrompt,
      rawOutput: response,
      durationMs: synthMs,
    };
    debugLog.push(synthDebug);
    yield { type: "debug", debug: synthDebug };

    const totalMs = Date.now() - t0;
    console.log("\n========================================");
    console.log("[PIPELINE] COMPLETE", {
      tool: toolName,
      totalMs,
    });
    console.log("========================================\n");

    yield {
      type: "done",
      result: {
        response,
        toolUsed: toolName,
        toolArgs: args,
        toolResult: toolResult.data,
        debugLog,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[PIPELINE] FATAL:", msg);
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