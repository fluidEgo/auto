/**
 * MCP Tool Definitions — SOTA for Small Models
 *
 * 7 deterministic tools designed for 1.5B–8B SLMs:
 * - Ultra-short descriptions (token economy)
 * - Clean structured output (easy for small models to synthesize)
 * - Real functionality (no fakes, no simulation)
 *
 * Tools: web_search, fetch_url, get_weather, execute_code,
 *        calculate_math, read_file, list_directory
 */

import { z } from "zod";
import * as cheerio from "cheerio";
import { execFile } from "child_process";
import { readFile, readdir, stat } from "fs/promises";
import path from "path";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ToolDef {
  name: string;
  description: string;
  parameters: z.ZodTypeAny;
  execute: (args: Record<string, unknown>) => Promise<ToolResult>;
}

export interface ToolResult {
  ok: boolean;
  data: unknown;
  error?: string;
}

// ─── Shared Helpers ──────────────────────────────────────────────────────────

const SAFE_HTTP = /^https?:\/\/.+/i;

function truncate(str: string, max: number): string {
  if (str.length <= max) return str;
  return str.slice(0, max) + `\n... [truncated, ${str.length} chars total]`;
}

// ─── Tool 1: web_search (DuckDuckGo) ─────────────────────────────────────────

const WebSearchArgs = z.object({
  query: z
    .string()
    .min(1)
    .max(200)
    .describe("Search query, e.g. 'latest AI news 2025'"),
});

async function duckduckgoSearch(query: string) {
  const SEARCH_URL = "https://html.duckduckgo.com/html/";
  const formBody = `q=${encodeURIComponent(query)}`;

  const res = await fetch(SEARCH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent":
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
      Accept: "text/html",
    },
    body: formBody,
    signal: AbortSignal.timeout(5000),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const html = await res.text();
  const $ = cheerio.load(html);
  const results: Array<{ title: string; url: string; snippet: string }> = [];

  $(".web-result, .result").each((_, el) => {
    const $el = $(el);
    const title =
      $el.find(".result__a").first().text().trim() ||
      $el.find("a.result__a").first().text().trim();
    const href = $el.find(".result__a").first().attr("href") || "";
    // DuckDuckGo redirects through /l/?uddg=ENCODED_URL
    let url = href;
    const uddgMatch = href.match(/uddg=([^&]+)/);
    if (uddgMatch) {
      try {
        url = decodeURIComponent(uddgMatch[1]);
      } catch {
        /* keep original */
      }
    }
    const snippet = $el.find(".result__snippet").text().trim();

    if (title && url && url.startsWith("http")) {
      results.push({ title, url, snippet: snippet || "No snippet available" });
    }
  });

  return results.slice(0, 8);
}

const webSearchTool: ToolDef = {
  name: "web_search",
  description: "Search the internet for current information",
  parameters: WebSearchArgs,
  execute: async (args) => {
    const { query } = WebSearchArgs.parse(args);
    try {
      const results = await duckduckgoSearch(query);
      if (results.length === 0) {
        return {
          ok: true,
          data: {
            query,
            results: [],
            note: "No results found. Try rephrasing the query.",
          },
        };
      }
      return { ok: true, data: { query, results } };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: `Search failed: ${err instanceof Error ? err.message : "unknown"}`,
      };
    }
  },
};

// ─── Tool 2: fetch_url ───────────────────────────────────────────────────────

const FetchUrlArgs = z.object({
  url: z
    .string()
    .min(1)
    .max(2000)
    .describe("Full URL starting with http:// or https://"),
});

const fetchUrlTool: ToolDef = {
  name: "fetch_url",
  description: "Read and extract text content from a web page",
  parameters: FetchUrlArgs,
  execute: async (args) => {
    const { url } = FetchUrlArgs.parse(args);
    if (!SAFE_HTTP.test(url)) {
      return { ok: false, data: null, error: "URL must start with http:// or https://" };
    }

    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,text/plain",
        },
        signal: AbortSignal.timeout(5000),
      });

      if (!res.ok) {
        return { ok: false, data: null, error: `HTTP ${res.status} from ${url}` };
      }

      const contentType = res.headers.get("content-type") || "";
      let text: string;

      if (contentType.includes("text/html") || contentType.includes("application/xhtml")) {
        const html = await res.text();
        const $ = cheerio.load(html);

        // Remove noise
        $("script, style, nav, footer, header, iframe, noscript, .ad, .ads, .sidebar, .menu").remove();

        // Try to get title
        const title =
          $("title").first().text().trim() ||
          $('meta[property="og:title"]').attr("content") ||
          "";

        // Get main content — prefer article/main, fall back to body
        const body =
          $("article").text() ||
          $("main").text() ||
          $("body").text() ||
          "";

        text = body
          .replace(/\s+/g, " ")
          .trim();

        return {
          ok: true,
          data: {
            url,
            title: title || "No title",
            text: truncate(text, 4000),
            charCount: text.length,
          },
        };
      } else {
        // Plain text, JSON, etc.
        text = await res.text();
        return {
          ok: true,
          data: {
            url,
            title: "Non-HTML content",
            text: truncate(text, 4000),
            charCount: text.length,
          },
        };
      }
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: `Fetch failed: ${err instanceof Error ? err.message : "unknown"}`,
      };
    }
  },
};

// ─── Tool 3: get_weather (wttr.in — free, no API key) ────────────────────────

const WeatherArgs = z.object({
  location: z
    .string()
    .min(1)
    .max(100)
    .describe("City name, e.g. 'Tokyo', 'New York', 'London'"),
});

const weatherTool: ToolDef = {
  name: "get_weather",
  description: "Get real-time weather for any location",
  parameters: WeatherArgs,
  execute: async (args) => {
    const { location } = WeatherArgs.parse(args);

    // Defensive guard: reject non-city strings like "today", "now"
    const bogusWords = ["today", "now", "tomorrow", "right now", "currently", "here"];
    const locLower = location.toLowerCase().trim();
    if (bogusWords.includes(locLower)) {
      return {
        ok: false,
        data: null,
        error: `No location specified — "${location}" is not a city. Provide a city name like "Tokyo" or "New York".`,
      };
    }

    try {
      const res = await fetch(
        `https://wttr.in/${encodeURIComponent(location)}?format=j1`,
        {
          headers: { "User-Agent": "curl/7.88" },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (!res.ok) throw new Error(`wttr.in returned ${res.status}`);
      const data = await res.json();
      const cur = data.current_condition?.[0];
      if (!cur) throw new Error("No current condition in response");

      return {
        ok: true,
        data: {
          location,
          temperature_C: cur.temp_C,
          temperature_F: cur.temp_F,
          feels_like_C: cur.FeelsLikeC,
          humidity: cur.humidity,
          weather: cur.weatherDesc?.[0]?.value || "Unknown",
          wind_speed_kmh: cur.windspeedKmph,
          wind_direction: cur.winddir16Point,
          visibility_km: cur.visibility,
          pressure_mb: cur.pressure,
          cloudcover: cur.cloudcover,
          uv_index: cur.uvIndex,
          observation_time: cur.observation_time,
        },
      };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: `Weather failed: ${err instanceof Error ? err.message : "unknown"}`,
      };
    }
  },
};

// ─── Tool 4: execute_code (Python / JavaScript) ──────────────────────────────

const ExecuteCodeArgs = z.object({
  code: z
    .string()
    .min(1)
    .max(3000)
    .describe("Code to execute"),
  language: z
    .enum(["python", "javascript"])
    .default("python")
    .describe("Programming language: 'python' or 'javascript'"),
});

const executeCodeTool: ToolDef = {
  name: "execute_code",
  description: "Run Python or JavaScript code and get the output",
  parameters: ExecuteCodeArgs,
  execute: async (args) => {
    const { code, language } = ExecuteCodeArgs.parse(args);
    const cmd = language === "python" ? "python3" : "node";
    const flag = language === "python" ? "-c" : "-e";

    try {
      const result = await new Promise<{
        stdout: string;
        stderr: string;
        exitCode: number;
      }>((resolve, reject) => {
        const proc = execFile(
          cmd,
          [flag, code],
          { timeout: 15000, maxBuffer: 1024 * 1024 }, // 1MB buffer
          (error, stdout, stderr) => {
            if (error && (error as NodeJS.ErrnoException & { killed?: boolean }).killed) {
              reject(new Error("Execution timed out (15s limit)"));
            } else {
              resolve({
                stdout: (stdout || "").trim(),
                stderr: (stderr || "").trim(),
                exitCode: error ? (typeof error.code === "number" ? error.code : 1) : 0,
              });
            }
          }
        );
        // Prevent stdin from hanging
        proc.stdin?.end();
      });

      const output = result.stdout || result.stderr || "(no output)";
      const success = result.exitCode === 0;

      return {
        ok: success,
        data: {
          language,
          exitCode: result.exitCode,
          output: truncate(output, 3000),
          ...(result.stderr && result.exitCode !== 0
            ? { errors: truncate(result.stderr, 1000) }
            : {}),
        },
      };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: `Code execution failed: ${err instanceof Error ? err.message : "unknown"}`,
      };
    }
  },
};

// ─── Tool 5: calculate_math ──────────────────────────────────────────────────

const MathArgs = z.object({
  expression: z
    .string()
    .min(1)
    .max(500)
    .describe("Math expression, e.g. '2^10 + sqrt(144)' or 'sin(pi/4)'"),
});

const mathTool: ToolDef = {
  name: "calculate_math",
  description: "Evaluate a mathematical expression precisely",
  parameters: MathArgs,
  execute: async (args) => {
    const { expression } = MathArgs.parse(args);
    // Build safe expression
    let safe = expression
      .replace(/sqrt\(/g, "Math.sqrt(")
      .replace(/cbrt\(/g, "Math.cbrt(")
      .replace(/sin\(/g, "Math.sin(")
      .replace(/cos\(/g, "Math.cos(")
      .replace(/tan\(/g, "Math.tan(")
      .replace(/log\(/g, "Math.log(")
      .replace(/log2\(/g, "Math.log2(")
      .replace(/log10\(/g, "Math.log10(")
      .replace(/abs\(/g, "Math.abs(")
      .replace(/pow\(/g, "Math.pow(")
      .replace(/floor\(/g, "Math.floor(")
      .replace(/ceil\(/g, "Math.ceil(")
      .replace(/round\(/g, "Math.round(")
      .replace(/pi/gi, "Math.PI")
      .replace(/\be\b/g, "Math.E")
      .replace(/\^/g, "**")
      .replace(/%/g, "/100");

    // Allow only safe characters: digits, operators, parens, dots, commas, Math.xxx
    if (/[^0-9+\-*/().,Math sQLcrtpigo2E\n]/.test(safe)) {
      return { ok: false, data: null, error: "Disallowed characters in expression" };
    }

    try {
      const result = new Function(`"use strict"; return (${safe})`)();
      return {
        ok: true,
        data: {
          expression,
          result:
            typeof result === "number"
              ? parseFloat(result.toPrecision(12))
              : String(result),
        },
      };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: `Math error: ${err instanceof Error ? err.message : "unknown"}`,
      };
    }
  },
};

// ─── Tool 6: read_file ───────────────────────────────────────────────────────

const PROJECT_ROOT = process.cwd();

const ReadFileArgs = z.object({
  path: z
    .string()
    .min(1)
    .max(500)
    .describe("File path relative to project root, e.g. 'src/app/page.tsx'"),
});

const readFileTool: ToolDef = {
  name: "read_file",
  description: "Read a file from the local project directory",
  parameters: ReadFileArgs,
  execute: async (args) => {
    const { path: filePath } = ReadFileArgs.parse(args);

    // Security: block path traversal
    const resolved = path.resolve(PROJECT_ROOT, filePath);
    if (!resolved.startsWith(PROJECT_ROOT)) {
      return { ok: false, data: null, error: "Path traversal blocked" };
    }

    try {
      const s = await stat(resolved);
      if (!s.isFile()) {
        return { ok: false, data: null, error: "Not a file" };
      }
      // Block binary files by extension
      const ext = path.extname(resolved).toLowerCase();
      const BLOCKED = [
        ".png", ".jpg", ".jpeg", ".gif", ".svg", ".ico", ".webp",
        ".woff", ".woff2", ".ttf", ".eot", ".otf",
        ".zip", ".gz", ".tar", ".7z", ".rar",
        ".exe", ".dll", ".so", ".dylib",
        ".mp4", ".mp3", ".wav", ".avi", ".mov",
        ".node", ".wasm", ".bin",
      ];
      if (BLOCKED.includes(ext)) {
        return { ok: false, data: null, error: `Binary file (${ext}) not readable` };
      }

      const content = await readFile(resolved, "utf-8");
      const lines = content.split("\n");
      const lineCount = lines.length;

      return {
        ok: true,
        data: {
          path: filePath,
          lineCount,
          size: content.length,
          content: truncate(content, 8000),
        },
      };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: `Read failed: ${err instanceof Error ? err.message : "unknown"}`,
      };
    }
  },
};

// ─── Tool 7: list_directory ──────────────────────────────────────────────────

const ListDirArgs = z.object({
  path: z
    .string()
    .max(500)
    .default(".")
    .describe("Directory path relative to project root, e.g. 'src/lib'"),
});

const listDirTool: ToolDef = {
  name: "list_directory",
  description: "List files and folders in a project directory",
  parameters: ListDirArgs,
  execute: async (args) => {
    const { path: dirPath } = ListDirArgs.parse(args);

    // Security: block path traversal
    const resolved = path.resolve(PROJECT_ROOT, dirPath);
    if (!resolved.startsWith(PROJECT_ROOT)) {
      return { ok: false, data: null, error: "Path traversal blocked" };
    }

    try {
      const entries = await readdir(resolved);
      const items = await Promise.all(
        entries.slice(0, 100).map(async (name) => {
          try {
            const s = await stat(path.join(resolved, name));
            return {
              name,
              type: s.isDirectory() ? "dir" : "file",
              size: s.isFile() ? s.size : undefined,
            };
          } catch {
            return { name, type: "unknown" };
          }
        })
      );

      return {
        ok: true,
        data: {
          path: dirPath,
          items: items.sort((a, b) => {
            // Dirs first, then alphabetical
            if (a.type === "dir" && b.type !== "dir") return -1;
            if (a.type !== "dir" && b.type === "dir") return 1;
            return a.name.localeCompare(b.name);
          }),
        },
      };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: `List failed: ${err instanceof Error ? err.message : "unknown"}`,
      };
    }
  },
};

// ─── Registry ────────────────────────────────────────────────────────────────

export const tools: Record<string, ToolDef> = {
  web_search: webSearchTool,
  fetch_url: fetchUrlTool,
  get_weather: weatherTool,
  execute_code: executeCodeTool,
  calculate_math: mathTool,
  read_file: readFileTool,
  list_directory: listDirTool,
};

export const toolNames = Object.keys(tools);

/** Ultra-compact list for routing prompt — 1 line per tool */
export function getToolListForRouting(): string {
  return Object.values(tools)
    .map((t) => `- ${t.name}: ${t.description}`)
    .join("\n");
}

/**
 * Full schema JSON for one tool (JIT injection into extraction prompt).
 * Designed for small models — minimal tokens, clear field names.
 */
export function getToolSchemaJSON(name: string): string {
  const tool = tools[name];
  if (!tool) return JSON.stringify({ error: "Unknown tool" });
  const shape = (tool.parameters as z.ZodObject<Record<string, z.ZodTypeAny>>)
    .shape;
  const fields: Record<string, string> = {};
  const defaults: Record<string, string> = {};
  for (const [key, val] of Object.entries(shape)) {
    fields[key] =
      (val as z.ZodString).description || "string";
    // Check for ZodDefault wrapper
    if (val instanceof z.ZodDefault) {
      const inner = (val as z.ZodDefault<z.ZodTypeAny>)._def.defaultValue;
      if (inner !== undefined) {
        defaults[key] = String(inner);
      }
    }
  }
  // CRITICAL: Do NOT include the tool name or a "parameters" wrapper key.
  // SLMs under 8B will mirror the schema structure verbatim.
  // If they see {"tool":"x","parameters":{...}}, they output exactly that
  // instead of just the flat args {"query":"..."}. This caused the #1
  // execution bug where Zod received {"tool":"web_search","parameters":{...}}
  // instead of {"query":"..."}.
  //
  // Output ONLY the flat field map + required list. The pipeline already
  // tells the model which tool was selected. It only needs the args schema.

  const requiredKeys = Object.keys(fields).filter((k) => !(k in defaults));
  const result: Record<string, unknown> = { ...fields };
  if (requiredKeys.length > 0) result.required = requiredKeys;
  if (Object.keys(defaults).length > 0) result.defaults = defaults;

  return JSON.stringify(result, null, 2);
}

/** Validate args with Zod then execute */
export async function runTool(
  name: string,
  args: Record<string, unknown>
): Promise<ToolResult> {
  const tool = tools[name];
  if (!tool)
    return { ok: false, data: null, error: `Unknown tool: ${name}` };
  const parsed = tool.parameters.safeParse(args);
  if (!parsed.success) {
    return {
      ok: false,
      data: null,
      error: `Validation: ${parsed.error.issues.map((i) => i.message).join(", ")}`,
    };
  }
  return tool.execute(parsed.data as Record<string, unknown>);
}