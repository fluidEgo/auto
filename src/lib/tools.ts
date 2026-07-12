/**
 * MCP Tool Definitions — SOTA for Small Models
 *
 * 7 deterministic tools designed for 1.5B–8B SLMs:
 * - Ultra-short descriptions (token economy)
 * - Clean structured output (easy for small models to synthesize)
 * - Real functionality (no fakes, no simulation)
 *
 * Tools: web_search, fetch_url, get_weather, execute_code,
 *        calculate_math, read_file, list_directory,
 *        search_codebase, read_file_chunk, query_pdf, fetch_url_markdown
 */

import { z } from "zod";
import * as cheerio from "cheerio";
import { execFile } from "child_process";
import { readFile, readdir, stat } from "fs/promises";
import path from "path";
import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import TurndownService from "turndown";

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
    .describe("Search query string"),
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
    .describe("City name"),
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
    .describe("Math expression supporting sqrt, sin, cos, log, pi, e, ^, etc."),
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

    // Allow only safe characters: digits, operators, parens, dots, commas, Math.xxx, spaces, newlines
    // After replacement, safe contains: 0-9 + - * / ( ) . , M a t h s q r t c b l o g i p o w f e n 2 E PI \n
    // Build a precise whitelist from the transformed expression
    const ALLOWED_RE = /^[0-9+\-*/().,\sMabcdefghilnopqrstvwxyEPI\n]+$/;
    if (!ALLOWED_RE.test(safe)) {
      return { ok: false, data: null, error: `Disallowed characters in expression: ${safe.replace(ALLOWED_RE, "").slice(0, 20)}` };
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
    .describe("File path relative to project root"),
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
    .describe("Directory path relative to project root (default '.')"),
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

// ─── Embedding Cache (lazy-loaded for query_pdf) ─────────────────────────────
// all-MiniLM-L6-v2 is ~80MB, first load downloads the model.
// Subsequent calls reuse the cached pipeline. Falls back to keyword
// search if the model fails to load (OOM, network, etc.).

let _embedPipeline: unknown = null;
let _embedLoading: Promise<unknown> | null = null;
const EMBED_FAILED = Symbol("EMBED_FAILED");

async function getEmbedPipeline() {
  if (_embedPipeline === EMBED_FAILED) return null;
  if (_embedPipeline) return _embedPipeline as ReturnType<
    Awaited<typeof import("@xenova/transformers")>["pipeline"]
  >;
  if (!_embedLoading) {
    _embedLoading = (async () => {
      try {
        const { pipeline, env } = await import("@xenova/transformers");
        env.allowLocalModels = false;
        _embedPipeline = await pipeline(
          "feature-extraction",
          "Xenova/all-MiniLM-L6-v2"
        );
        console.log("[TOOLS] Embedding model loaded (all-MiniLM-L6-v2)");
      } catch (err) {
        console.error("[TOOLS] Failed to load embedding model:", err);
        _embedPipeline = EMBED_FAILED;
      }
      return _embedPipeline;
    })();
  }
  return _embedLoading;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0,
    normA = 0,
    normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) + 1e-8);
}

function chunkText(
  text: string,
  chunkSize = 500,
  overlap = 50
): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + chunkSize, text.length);
    if (end < text.length) {
      const lastPeriod = text.lastIndexOf(".", end);
      const lastNewline = text.lastIndexOf("\n", end);
      const breakPoint = Math.max(lastPeriod, lastNewline);
      if (breakPoint > start + chunkSize * 0.5) end = breakPoint + 1;
    }
    chunks.push(text.slice(start, end).trim());
    start = end - overlap;
    if (start >= text.length - overlap) break;
  }
  return chunks.filter((c) => c.length > 50);
}

// ─── Tool 8: search_codebase (ripgrep) ──────────────────────────────────────
// Read-only. No mediation needed.

const SearchCodebaseArgs = z.object({
  pattern: z
    .string()
    .min(1)
    .max(200)
    .describe("Search pattern (regex supported)"),
  directory: z
    .string()
    .max(500)
    .default(".")
    .describe("Directory to search, relative to project root (default '.')"),
});

const searchCodebaseTool: ToolDef = {
  name: "search_codebase",
  description: "Search codebase for keywords using ripgrep (top 15 results)",
  parameters: SearchCodebaseArgs,
  execute: async (args) => {
    const { pattern, directory } = SearchCodebaseArgs.parse(args);
    const resolved = path.resolve(PROJECT_ROOT, directory);
    if (!resolved.startsWith(PROJECT_ROOT)) {
      return { ok: false, data: null, error: "Path traversal blocked" };
    }

    try {
      const results = await new Promise<
        Array<{ file: string; line: number; content: string }>
      >((resolve, reject) => {
        const proc = execFile(
          "rg",
          [
            "--max-count", "1",
            "-n",
            "--no-heading",
            "-g", "!node_modules",
            "-g", "!.next",
            "-g", "!.git",
            "-g", "!dist",
            "-g", "!*.min.js",
            "-g", "!*.min.css",
            "-g", "!*.lock",
            "-g", "!package-lock.json",
            pattern,
            resolved,
          ],
          { timeout: 5000, maxBuffer: 1024 * 512 },
          (error, stdout) => {
            if (error) {
              const code = (error as NodeJS.ErrnoException & { killed?: boolean }).code as string | number | undefined;
              if (code === 1 || code === 2 || code === "1" || code === "2") {
                resolve([]); // No matches or bad regex
                return;
              }
              reject(error);
              return;
            }
            const lines = (stdout || "").trim().split("\n").filter(Boolean);
            const parsed = lines.slice(0, 15).map((line) => {
              const colonIdx = line.indexOf(":");
              const rest = line.slice(colonIdx + 1);
              const secondColon = rest.indexOf(":");
              const file = line.slice(resolved.length + 1, colonIdx);
              const lineNum = parseInt(rest.slice(0, secondColon), 10);
              const content = rest.slice(secondColon + 1).trim();
              return {
                file,
                line: lineNum,
                content: content.slice(0, 120),
              };
            });
            resolve(parsed);
          }
        );
        proc.stdin?.end();
      });

      return {
        ok: true,
        data: {
          pattern,
          directory,
          results,
          count: results.length,
          note:
            results.length === 0
              ? "No matches found. Try a different pattern."
              : undefined,
        },
      };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: `Codebase search failed: ${err instanceof Error ? err.message : "unknown"}`,
      };
    }
  },
};

// ─── Tool 9: read_file_chunk ────────────────────────────────────────────────
// Read-only. REQUIRES start_line and end_line — refuses full file reads.
// This is critical for context window protection on small models.

const ReadFileChunkArgs = z.object({
  path: z
    .string()
    .min(1)
    .max(500)
    .describe("File path relative to project root"),
  start_line: z
    .coerce
    .number()
    .int()
    .min(1)
    .describe("1-indexed starting line number"),
  end_line: z
    .coerce
    .number()
    .int()
    .min(1)
    .describe("1-indexed ending line number"),
});

const readFileChunkTool: ToolDef = {
  name: "read_file_chunk",
  description: "Read a specific line range from a file (needs start/end lines)",
  parameters: ReadFileChunkArgs,
  execute: async (args) => {
    const { path: filePath, start_line, end_line } =
      ReadFileChunkArgs.parse(args);

    // Enforce max 100-line window to protect context
    const MAX_CHUNK = 100;
    let effectiveEnd = end_line;
    if (effectiveEnd - start_line > MAX_CHUNK) {
      effectiveEnd = start_line + MAX_CHUNK;
    }

    const resolved = path.resolve(PROJECT_ROOT, filePath);
    if (!resolved.startsWith(PROJECT_ROOT)) {
      return { ok: false, data: null, error: "Path traversal blocked" };
    }

    try {
      const s = await stat(resolved);
      if (!s.isFile()) {
        return { ok: false, data: null, error: "Not a file" };
      }

      const ext = path.extname(resolved).toLowerCase();
      const BLOCKED = [
        ".png", ".jpg", ".jpeg", ".gif", ".svg", ".ico", ".webp",
        ".woff", ".woff2", ".ttf", ".eot", ".otf",
        ".zip", ".gz", ".tar", ".7z", ".rar",
        ".exe", ".dll", ".so", ".dylib",
        ".mp4", ".mp3", ".wav", ".avi", ".mov",
        ".node", ".wasm", ".bin", ".pdf",
      ];
      if (BLOCKED.includes(ext)) {
        return {
          ok: false,
          data: null,
          error: `Binary file (${ext}) not readable as text chunk`,
        };
      }

      const content = await readFile(resolved, "utf-8");
      const lines = content.split("\n");
      const totalLines = lines.length;
      const chunk = lines.slice(start_line - 1, effectiveEnd).join("\n");

      return {
        ok: true,
        data: {
          path: filePath,
          start_line,
          end_line: Math.min(effectiveEnd, totalLines),
          total_lines: totalLines,
          lines_returned: chunk.split("\n").length,
          content: truncate(chunk, 4000),
        },
      };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: `Chunk read failed: ${err instanceof Error ? err.message : "unknown"}`,
      };
    }
  },
};

// ─── Tool 10: query_pdf (CPU-bound RAG) ─────────────────────────────────────
// Read-only. Uses pdf-parse for extraction, @xenova/transformers for
// all-MiniLM-L6-v2 embeddings on CPU. Falls back to keyword search
// if the model fails to load.

const QueryPdfArgs = z.object({
  path: z
    .string()
    .min(1)
    .max(500)
    .describe("Path to the PDF file relative to project root"),
  query: z
    .string()
    .min(1)
    .max(300)
    .describe("Natural language question about the PDF content"),
});

const queryPdfTool: ToolDef = {
  name: "query_pdf",
  description: "Search a PDF file for relevant content (returns top 3 matches)",
  parameters: QueryPdfArgs,
  execute: async (args) => {
    const { path: filePath, query } = QueryPdfArgs.parse(args);
    const resolved = path.resolve(PROJECT_ROOT, filePath);
    if (!resolved.startsWith(PROJECT_ROOT)) {
      return { ok: false, data: null, error: "Path traversal blocked" };
    }

    try {
      // Step 1: Extract text from PDF
      const buffer = await readFile(resolved);
      const pdfParseMod = await import("pdf-parse");
      // pdf-parse exports vary between CJS/ESM — handle both shapes
      const pdfParse: (buf: Buffer) => Promise<{ text: string; numpages?: number }> =
        (pdfParseMod as unknown as Record<string, unknown>).default && typeof (pdfParseMod as unknown as Record<string, unknown>).default === "function"
          ? (pdfParseMod as unknown as Record<string, unknown>).default as (buf: Buffer) => Promise<{ text: string }>
          : (pdfParseMod as unknown as (buf: Buffer) => Promise<{ text: string }>);
      const pdfData = await pdfParse(buffer as unknown as Buffer);
      const fullText = pdfData.text;
      if (!fullText || fullText.trim().length < 50) {
        return {
          ok: false,
          data: null,
          error:
            "PDF contains no extractable text (may be image-based or encrypted)",
        };
      }

      // Step 2: Chunk text (500 chars, 50 overlap)
      const chunks = chunkText(fullText);
      if (chunks.length === 0) {
        return { ok: false, data: null, error: "PDF text could not be chunked" };
      }

      // Step 3: Try semantic search with embeddings
      const model = await getEmbedPipeline();
      if (model) {
        try {
          const modelFn = model as (text: string, opts: Record<string, unknown>) => Promise<{ data: Float32Array | number[] }>;
          const queryOutput = await modelFn(query, {
            pooling: "mean",
            normalize: true,
          });
          const queryVec = Array.from(
            (queryOutput.data as Float32Array) || []
          );

          const scored = await Promise.all(
            chunks.map(async (chunk, i) => {
              const chunkOutput = await modelFn(chunk, {
                pooling: "mean",
                normalize: true,
              });
              const chunkVec = Array.from(
                (chunkOutput.data as Float32Array) || []
              );
              const score = cosineSimilarity(queryVec, chunkVec);
              return { index: i, chunk, score };
            })
          );

          scored.sort((a, b) => b.score - a.score);
          const top3 = scored.slice(0, 3);

          return {
            ok: true,
            data: {
              query,
              pdf: filePath,
              total_chunks: chunks.length,
              method: "semantic (all-MiniLM-L6-v2)",
              results: top3.map((r, i) => ({
                rank: i + 1,
                relevance: parseFloat(r.score.toFixed(4)),
                text: truncate(r.chunk, 800),
              })),
            },
          };
        } catch (embedErr) {
          console.error(
            "[TOOLS] Embedding inference failed, falling back to keywords:",
            embedErr
          );
          // Fall through to keyword search
        }
      }

      // Fallback: keyword-based search
      console.log("[TOOLS] Using keyword fallback for PDF search");
      const queryWords = query
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 2);
      const scored = chunks
        .map((chunk, i) => {
          const lower = chunk.toLowerCase();
          let score = 0;
          for (const word of queryWords) {
            const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const regex = new RegExp(escaped, "gi");
            const matches = lower.match(regex);
            score += matches?.length || 0;
          }
          return { index: i, chunk, score };
        })
        .sort((a, b) => b.score - a.score);

      const top3 = scored.slice(0, 3);
      return {
        ok: true,
        data: {
          query,
          pdf: filePath,
          total_chunks: chunks.length,
          method: "keyword (embedding model unavailable)",
          results: top3.map((r, i) => ({
            rank: i + 1,
            relevance: r.score,
            text: truncate(r.chunk, 800),
          })),
        },
      };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: `PDF query failed: ${err instanceof Error ? err.message : "unknown"}`,
      };
    }
  },
};

// ─── Tool 11: fetch_url_markdown (readability + turndown) ───────────────────
// Read-only. Strips all navbars, footers, scripts, CSS using
// @mozilla/readability, converts to clean Markdown via turndown.
// Truncated to 3000 chars to protect small model context windows.

const FetchMarkdownArgs = z.object({
  url: z
    .string()
    .min(1)
    .max(2000)
    .describe("Full URL starting with http:// or https://"),
});

const fetchMarkdownTool: ToolDef = {
  name: "fetch_url_markdown",
  description: "Extract clean markdown from a web page (strips nav/CSS/scripts)",
  parameters: FetchMarkdownArgs,
  execute: async (args) => {
    const { url } = FetchMarkdownArgs.parse(args);
    if (!SAFE_HTTP.test(url)) {
      return {
        ok: false,
        data: null,
        error: "URL must start with http:// or https://",
      };
    }

    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml",
        },
        signal: AbortSignal.timeout(5000),
      });

      if (!res.ok) {
        return { ok: false, data: null, error: `HTTP ${res.status} from ${url}` };
      }

      const html = await res.text();

      // JSDOM + Readability to strip noise
      const dom = new JSDOM(html, { url });
      const reader = new Readability(dom.window.document);
      const article = reader.parse();

      if (!article || !article.content) {
        return {
          ok: false,
          data: null,
          error:
            "Could not extract readable content. The page may be JS-rendered or blocked.",
        };
      }

      // Convert clean DOM to Markdown
      const turndown = new TurndownService({
        headingStyle: "atx",
        codeBlockStyle: "fenced",
        bulletListMarker: "-",
      });
      const markdown = turndown.turndown(article.content);

      // Aggressive truncation for SLM context windows
      const truncated = markdown.slice(0, 3000);

      return {
        ok: true,
        data: {
          url,
          title: article.title || "No title",
          excerpt: article.excerpt || "",
          markdown: truncated,
          charCount: markdown.length,
          truncated: markdown.length > 3000,
        },
      };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: `Markdown fetch failed: ${err instanceof Error ? err.message : "unknown"}`,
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
  search_codebase: searchCodebaseTool,
  read_file_chunk: readFileChunkTool,
  query_pdf: queryPdfTool,
  fetch_url_markdown: fetchMarkdownTool,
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