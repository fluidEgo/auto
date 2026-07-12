/**
 * Agent Pipeline — 4-Step State Machine (Tool-RAG)
 *
 * Optimized for 1.5B–8B SLMs:
 * - Few-shot routing (examples teach the format, no yapping)
 * - Keyword fallback when model hallucinates
 * - JIT schema injection (only 1 tool schema per call)
 * - Result truncation (preserve context for small windows)
 * - Proposal mindset: model outputs intent, pipeline executes
 *
 * Steps: ROUTE → EXTRACT → EXECUTE → SYNTHESIZE
 */

import { chat, chatStream } from "./ollama";
import {
  tools,
  getToolListForRouting,
  getToolSchemaJSON,
  runTool,
  toolNames,
} from "./tools";
import { z } from "zod";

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

// ─── Routing Prompt (few-shot, ultra-minimal) ────────────────────────────────

const ROUTE_SYS = `You are a classifier. Output EXACTLY one line.
Do NOT explain. Do NOT add punctuation after your answer.

TOOL: web_search
TOOL: fetch_url
TOOL: get_weather
TOOL: execute_code
TOOL: calculate_math
TOOL: read_file
TOOL: list_directory
TOOL: search_codebase
TOOL: read_file_chunk
TOOL: query_pdf
TOOL: fetch_url_markdown
DIRECT_ANSWER

Examples:
"weather in paris" → TOOL: get_weather
"search for latest AI news" → TOOL: web_search
"what is 15% of 340" → TOOL: calculate_math
"read this page https://example.com" → TOOL: fetch_url
"calculate the fibonacci sequence" → TOOL: execute_code
"show me the pipeline code" → TOOL: read_file
"what files are in src/lib" → TOOL: list_directory
"find where auth is handled" → TOOL: search_codebase
"read lines 45-80 of tools.ts" → TOOL: read_file_chunk
"search the PDF for neural network info" → TOOL: query_pdf
"get markdown from https://example.com" → TOOL: fetch_url_markdown
"hello how are you" → DIRECT_ANSWER
"explain quantum computing" → DIRECT_ANSWER`;

// ─── Keyword → tool fallback map ─────────────────────────────────────────────
// When the model fails to output a valid route, match keywords.

const KEYWORD_MAP: Array<{ keywords: string[]; tool: string }> = [
  { keywords: ["weather", "temperature", "forecast", "rain", "snow", "humid"], tool: "get_weather" },
  { keywords: ["search", "look up", "find", "google", "latest news", "current", "who is", "what is the latest"], tool: "web_search" },
  { keywords: ["calculate", "math", "compute", "how much is", "sum of", "integral", "derivative", "fibonacci", "prime"], tool: "calculate_math" },
  { keywords: ["run code", "execute", "python", "javascript", "script", "code this", "program", "function that"], tool: "execute_code" },
  { keywords: ["read file", "show file", "open file", "file content", "source code", "code of"], tool: "read_file" },
  { keywords: ["list", "directory", "folder", "files in", "ls ", "what files", "browse"], tool: "list_directory" },
  { keywords: ["fetch", "scrape", "read this url", "read this page", "open this link", "visit"], tool: "fetch_url" },
  { keywords: ["search codebase", "find in code", "grep", "where is", "which file has", "search for function", "find where"], tool: "search_codebase" },
  { keywords: ["read lines", "read chunk", "show lines", "specific line", "line range"], tool: "read_file_chunk" },
  { keywords: ["search pdf", "query pdf", "find in pdf", "pdf content", "look in pdf"], tool: "query_pdf" },
  { keywords: ["markdown from", "clean page", "get markdown", "article from url"], tool: "fetch_url_markdown" },
];

function keywordFallback(message: string): string | null {
  const lower = message.toLowerCase();
  for (const entry of KEYWORD_MAP) {
    for (const kw of entry.keywords) {
      if (lower.includes(kw)) {
        return entry.tool;
      }
    }
  }
  return null;
}

// ─── Extraction Prompts (anti-bleed, type-enforcing) ─────────────────────────

const EXTRACT_SYS = `You are an expert data extraction parser. Your ONLY job is to extract arguments from the user's input to populate a JSON object for the tool: {{TOOL_NAME}}.

Schema:
{{SCHEMA}}
(Note: Examples provided in the schema are abstract. DO NOT copy them unless they exactly match the user's request.)

STRICT RULES:
1. Output ONLY a flat, valid JSON object. No markdown formatting, no conversational text, no explanations.
2. TYPE ENFORCEMENT: Ensure numeric fields are actual JSON numbers (e.g., 45), not strings (e.g., "45").
3. NO HALLUCINATION: Do not invent parameters that the user did not provide.
4. REGEX & SEARCH PATTERNS: If a parameter requires a search pattern or regex, TRANSLATE the user's natural language into a valid programmatic pattern.
   - Bad: "Search for API routes" -> "API routes"
   - Good: "Search for API routes" -> "export async function (GET|POST|PUT|DELETE)"
5. Do NOT wrap in {"tool":...,"parameters":...}. Do NOT include the tool name.

User Input: {{USER_INPUT}}

Output ONLY flat JSON:`;

const EXTRACT_FIX_SYS = `Your previous JSON was invalid or wrapped incorrectly.
Output ONLY a flat JSON object with the parameter values.

Schema:
{{SCHEMA}}

RULES:
- Numeric fields MUST be JSON numbers, not strings.
- Do NOT include "tool" or "parameters" keys.
- Do NOT invent values the user did not provide.

Your broken output was:
{{PREVIOUS}}

Fix it. Output ONLY flat JSON:`;

// ─── Synthesis Prompts (anti-hallucination, factual grounding) ───────────────

const SYNTH_SYS = `You are an intelligent data-formatting assistant. A tool has just been executed to answer the user's query.

STRICT SYNTHESIS RULES:
1. FACTUAL GROUNDING: You MUST formulate your response using strictly the data provided in the Tool Result.
2. ZERO INFERENCE: Do NOT calculate, adjust, or infer any metrics (e.g., do not calculate weather index relationships, do not adjust math formulas). If the JSON says the temperature is 26 and feels like 22, report exactly that without questioning or altering it.
3. CONCISE DELIVERY: Present the information naturally and clearly. Do not mention the JSON payload, the schema, or the internal tools to the user.
4. ERROR HANDLING: If the Tool Result contains an error message, politely explain the error to the user without fabricating a solution.`;

const DIRECT_SYS = `You are a helpful assistant. Answer concisely. If the user asks something that requires tools (web search, weather, calculations, code, files), mention which tool could help. Do NOT make up facts or data.`;

// ─── Result Truncation for Small Models ──────────────────────────────────────
// Keep tool results under this many chars so the synthesis prompt
// doesn't blow out the context window of 1.5B–4B models.

const MAX_TOOL_RESULT_CHARS = 3000;

function truncateResult(data: unknown): unknown {
  const json = JSON.stringify(data);
  if (json.length <= MAX_TOOL_RESULT_CHARS) return data;
  try {
    // Try to truncate at JSON level for arrays
    const parsed = JSON.parse(json);
    if (Array.isArray(parsed) && parsed.length > 3) {
      const truncated = parsed.slice(0, 3);
      truncated.push(`... (${parsed.length - 3} more items truncated)`);
      return truncated;
    }
  } catch {
    /* not valid JSON after truncation, fall through */
  }
  // Fallback: return string-truncated version
  return json.slice(0, MAX_TOOL_RESULT_CHARS) + "... [truncated]";
}

// ─── JSON Parser (multi-strategy) ─────────────────────────────────────────────

function parseJSON(text: string): Record<string, unknown> | null {
  // Strategy 1: Direct parse
  try {
    const p = JSON.parse(text.trim());
    if (p && typeof p === "object" && !Array.isArray(p))
      return p as Record<string, unknown>;
  } catch {
    /* continue */
  }

  // Strategy 2: Extract from ```json ... ``` block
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

  // Strategy 3: Brace matching — find first { ... } pair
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

  // Strategy 4: Try to find something that looks like "key": "value" pairs
  // and wrap in braces
  const kvMatch = text.match(/"(\w+)"\s*:\s*("([^"]*)"|(\d+\.?\d*)|(\w+))/g);
  if (kvMatch && kvMatch.length >= 1) {
    try {
      const reconstructed = "{" + kvMatch.join(", ") + "}";
      const p = JSON.parse(reconstructed);
      if (p && typeof p === "object" && !Array.isArray(p))
        return p as Record<string, unknown>;
    } catch {
      /* final fallback failed */
    }
  }

  return null;
}

// ─── Unified Input Schema Normalization ─────────────────────────────────────
// SLMs frequently echo back schema structure (wrapping args in
// {"tool":"x","parameters":{...}} or {"name":"x","arguments":{...}})
// instead of outputting flat {"query":"..."}. This function
// structurally unwraps any known wrapper pattern so Zod always
// receives the correct flat arg shape.

function normalizeArgs(
  parsed: Record<string, unknown>
): Record<string, unknown> {
  // Already flat — no "tool"/"parameters"/"name"/"arguments" wrapper keys
  const wrapperKeys = ["tool", "name", "function", "parameters", "arguments", "args", "input"];
  const hasWrapperKey = Object.keys(parsed).some((k) => wrapperKeys.includes(k));

  if (!hasWrapperKey) return parsed;

  // Strategy 1: {"parameters": {...}} or {"arguments": {...}} or {"args": {...}} or {"input": {...}}
  for (const wrapper of ["parameters", "arguments", "args", "input"]) {
    if (wrapper in parsed && typeof parsed[wrapper] === "object" && parsed[wrapper] !== null) {
      const inner = parsed[wrapper] as Record<string, unknown>;
      console.log(`[PIPELINE]   normalizeArgs: unwrapped "${wrapper}" key`);
      return inner;
    }
  }

  // Strategy 2: {"tool": "x", "parameters": {"query": "..."}} — strip known non-arg keys
  const argKeys = Object.keys(parsed).filter((k) => !wrapperKeys.includes(k));
  if (argKeys.length > 0) {
    const flat: Record<string, unknown> = {};
    for (const k of argKeys) {
      flat[k] = parsed[k];
    }
    console.log(`[PIPELINE]   normalizeArgs: stripped wrapper keys, kept ${argKeys.join(",")}`);
    return flat;
  }

  // Nothing to unwrap
  return parsed;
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
    const routeSys = ROUTE_SYS;
    console.log("[PIPELINE]   user:", userMessage);

    const routeT = Date.now();
    const routeRaw = await chat(baseUrl, model, routeSys, userMessage, {
      temperature: 0.0, // Deterministic for classification
      numPredict: 64,   // Very short — just the tool name
    });
    const routeMs = Date.now() - routeT;

    console.log("[PIPELINE]   raw output:", JSON.stringify(routeRaw));
    console.log("[PIPELINE]   took:", routeMs, "ms");

    // Parse routing output
    let toolName: string | null = null;
    let isDirect = false;

    const toolMatch = routeRaw.match(/TOOL:\s*(\w+)/);
    if (toolMatch && tools[toolMatch[1]]) {
      toolName = toolMatch[1];
    } else if (routeRaw.includes("DIRECT_ANSWER") && !toolMatch) {
      isDirect = true;
    }

    // KEYWORD FALLBACK — if model hallucinated, use keywords
    if (!toolName && !isDirect) {
      const kw = keywordFallback(userMessage);
      if (kw) {
        console.log("[PIPELINE]   keyword fallback:", kw, "(model failed to route)");
        toolName = kw;
      } else {
        isDirect = true;
        console.log("[PIPELINE]   keyword fallback: DIRECT_ANSWER (no match)");
      }
    }

    const routeDebug: DebugStep = {
      step: "routing",
      systemPrompt: routeSys,
      userPrompt: userMessage,
      rawOutput: routeRaw,
      parsed: toolName
        ? { decision: `TOOL: ${toolName}` }
        : { decision: "DIRECT_ANSWER" },
      durationMs: routeMs,
    };

    if (isDirect) {
      console.log("[PIPELINE]   → DIRECT_ANSWER");
      debugLog.push(routeDebug);
      yield { type: "debug", debug: routeDebug };

      // Direct answer — stream synthesis
      console.log("[PIPELINE] ── Direct Answer ──");
      const synthT = Date.now();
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
      const synthMs = Date.now() - synthT;
      console.log("[PIPELINE]   response:", response.slice(0, 200));
      console.log("[PIPELINE]   took:", synthMs, "ms");

      debugLog.push({
        step: "direct_synthesis",
        systemPrompt: DIRECT_SYS,
        userPrompt: userMessage,
        rawOutput: response,
        durationMs: synthMs,
      });

      yield {
        type: "done",
        result: { response, toolUsed: null, toolArgs: null, toolResult: null, debugLog },
      };
      console.log("[PIPELINE] END (direct)\n");
      return;
    }

    if (!toolName || !tools[toolName]) {
      // Should not reach here, but just in case
      const fallback = keywordFallback(userMessage);
      if (fallback) {
        toolName = fallback;
      } else {
        console.log("[PIPELINE]   ABORT: no valid tool determined");
        debugLog.push(routeDebug);
        yield { type: "debug", debug: routeDebug };
        yield {
          type: "done",
          result: {
            response: `Could not determine which tool to use. Model output: "${routeRaw.slice(0, 100)}". Available tools: ${toolNames.join(", ")}`,
            toolUsed: null, toolArgs: null, toolResult: null, debugLog,
            error: "Routing failed",
          },
        };
        return;
      }
    }

    debugLog.push(routeDebug);
    yield { type: "debug", debug: routeDebug };
    console.log("[PIPELINE]   → TOOL:", toolName);

    // ── STEP 2: EXTRACTION ─────────────────────────────────────────────────
    console.log("\n[PIPELINE] ── Step 2: EXTRACTION ──");
    const schemaJSON = getToolSchemaJSON(toolName);
    const extractSys = EXTRACT_SYS
      .replace("{{TOOL_NAME}}", toolName)
      .replace("{{SCHEMA}}", schemaJSON)
      .replace("{{USER_INPUT}}", userMessage);
    console.log("[PIPELINE]   system:", extractSys.slice(0, 300));
    console.log("[PIPELINE]   user:", userMessage);

    const extractT = Date.now();
    let extractRaw = await chat(baseUrl, model, extractSys, userMessage, {
      temperature: 0.0,
      numPredict: 256,
    });
    let args = parseJSON(extractRaw);
    let attempts = 1;

    if (!args) {
      console.log("[PIPELINE]   attempt 1 failed, retrying with correction...");
      const fixSys = EXTRACT_FIX_SYS
        .replace("{{SCHEMA}}", schemaJSON)
        .replace("{{PREVIOUS}}", extractRaw);
      extractRaw = await chat(baseUrl, model, fixSys, userMessage, {
        temperature: 0.0,
        numPredict: 256,
      });
      args = parseJSON(extractRaw);
      attempts = 2;
    }

    // If still null, try one more time with a very explicit prompt
    if (!args) {
      console.log("[PIPELINE]   attempt 2 failed, trying direct instruction...");
      const tool = tools[toolName];
      const shape = (tool.parameters as z.ZodObject<Record<string, z.ZodTypeAny>>).shape;
      const fields = Object.keys(shape).join(", ");
      const directPrompt = `Output a JSON object with these fields: ${fields}\n\nTool: ${toolName}\nUser message: ${userMessage}\n\nOutput JSON:`;
      extractRaw = await chat(baseUrl, model, "Output ONLY a JSON object. Nothing else.", directPrompt, {
        temperature: 0.0,
        numPredict: 256,
      });
      args = parseJSON(extractRaw);
      attempts = 3;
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
          response: `Failed to extract arguments for "${toolName}" after ${attempts} attempts.\n\nRaw LLM output:\n\`\`\`\n${extractRaw.slice(0, 300)}\n\`\`\``,
          toolUsed: toolName, toolArgs: null, toolResult: null, debugLog,
          error: "JSON extraction failed",
        },
      };
      return;
    }

    // ── NORMALIZE ARGS ──────────────────────────────────────────────────
    // Defense-in-depth: SLMs frequently wrap args in {"tool":...,"parameters":{...}}
    // even after prompt fixes. This unwrapper catches it structurally.
    if (args) {
      args = normalizeArgs(args);
    }

    // ── STEP 3: EXECUTION ──────────────────────────────────────────────────
    console.log("\n[PIPELINE] ── Step 3: EXECUTION ──");
    console.log("[PIPELINE]   tool:", toolName);
    console.log("[PIPELINE]   args:", JSON.stringify(args));

    const execT = Date.now();
    const toolResult = await runTool(toolName, args);
    const execMs = Date.now() - execT;

    // Truncate result for small model context windows
    const truncatedData = toolResult.data
      ? truncateResult(toolResult.data)
      : null;

    console.log("[PIPELINE]   result (truncated):", JSON.stringify(truncatedData)?.slice(0, 300));
    console.log("[PIPELINE]   took:", execMs, "ms");

    const execDebug: DebugStep = {
      step: "execution",
      systemPrompt: "",
      userPrompt: `${toolName}(${JSON.stringify(args)})`,
      rawOutput: JSON.stringify(truncatedData, null, 2),
      parsed: truncatedData,
      durationMs: execMs,
      error: toolResult.ok ? undefined : toolResult.error,
    };
    debugLog.push(execDebug);
    yield { type: "debug", debug: execDebug };

    // ── STEP 4: SYNTHESIS ──────────────────────────────────────────────────
    console.log("\n[PIPELINE] ── Step 4: SYNTHESIS ──");

    // Error boundary: if tool failed, feed the error message into synthesis
    // so the model can explain the issue instead of seeing null
    let synthData: string;
    if (!toolResult.ok) {
      synthData = `ERROR: ${toolResult.error || "Tool execution failed"}`;
      console.log("[PIPELINE]   tool failed, passing error to synthesis:", synthData);
    } else {
      synthData = JSON.stringify(truncatedData);
    }

    const synthPrompt = `User Query: ${userMessage}
Tool Executed: ${toolName}
Tool Result: ${synthData}

${toolResult.ok ? "Synthesize the final response now:" : "The tool failed. Explain the error to the user."}`;
    console.log("[PIPELINE]   user prompt length:", synthPrompt.length);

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
    console.log("[PIPELINE] COMPLETE", { tool: toolName, totalMs });
    console.log("========================================\n");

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
    console.error("[PIPELINE] FATAL:", msg);
    yield {
      type: "done",
      result: {
        response: `Pipeline error: ${msg}`,
        toolUsed: null, toolArgs: null, toolResult: null, debugLog,
        error: msg,
      },
    };
  }
}