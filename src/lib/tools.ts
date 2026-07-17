// src/lib/tools.ts
import { z } from "zod";
import { mcpClient } from "./mcp-client";

export interface ToolDef {
  name: string;
  description: string;
  parameters: z.ZodTypeAny;
}

export interface ToolResult {
  ok: boolean;
  data: unknown;
  error?: string;
}

// ─── Pure Zod Schemas (No NitroStack decorators) ──────────────────────────────
const webSearchSchema = z.object({
  query: z.string().min(1).max(200).describe("Search query string"),
});

const fetchUrlSchema = z.object({
  url: z.string().min(1).max(2000).describe("Full URL starting with http:// or https://"),
});

const getWeatherSchema = z.object({
  location: z.string().min(1).max(100).describe("City name"),
});

const executeCodeSchema = z.object({
  idempotency_key: z.string().uuid().describe("UUID v4 idempotency key"),
  code: z.string().min(1).max(3000).describe("Code to execute"),
  language: z.enum(["python", "javascript"]).default("python").describe("Programming language"),
});

const calculateMathSchema = z.object({
  expression: z.string().min(1).max(500).describe("Math expression"),
});

const readFileSchema = z.object({
  path: z.string().min(1).max(500).describe("File path relative to project root"),
});

const listDirectorySchema = z.object({
  path: z.string().max(500).default(".").describe("Directory path"),
});

const searchCodebaseSchema = z.object({
  pattern: z.string().min(1).max(200).describe("Search pattern"),
  directory: z.string().max(500).default(".").describe("Directory to search"),
});

const readFileChunkSchema = z.object({
  path: z.string().min(1).max(500).describe("File path"),
  start_line: z.coerce.number().int().min(1).describe("Starting line number"),
  end_line: z.coerce.number().int().min(1).describe("Ending line number"),
});

const queryPdfSchema = z.object({
  path: z.string().min(1).max(500).describe("Path to the PDF file"),
  query: z.string().min(1).max(300).describe("Natural language question"),
});

const fetchUrlMarkdownSchema = z.object({
  url: z.string().min(1).max(2000).describe("Full URL starting with http:// or https://"),
});

// ─── Tool Registry ───────────────────────────────────────────────────────────
export const tools: Record<string, ToolDef> = {
  web_search: { name: "web_search", description: "Search the internet for current information", parameters: webSearchSchema },
  fetch_url: { name: "fetch_url", description: "Read and extract text content from a web page", parameters: fetchUrlSchema },
  get_weather: { name: "get_weather", description: "Get real-time weather for any location", parameters: getWeatherSchema },
  execute_code: { name: "execute_code", description: "Run Python or JavaScript code and get the output", parameters: executeCodeSchema },
  calculate_math: { name: "calculate_math", description: "Evaluate a mathematical expression precisely", parameters: calculateMathSchema },
  read_file: { name: "read_file", description: "Read a file from the local project directory", parameters: readFileSchema },
  list_directory: { name: "list_directory", description: "List files and folders in a project directory", parameters: listDirectorySchema },
  search_codebase: { name: "search_codebase", description: "Search codebase for keywords using ripgrep", parameters: searchCodebaseSchema },
  read_file_chunk: { name: "read_file_chunk", description: "Read a specific line range from a file", parameters: readFileChunkSchema },
  query_pdf: { name: "query_pdf", description: "Search a PDF file for relevant content", parameters: queryPdfSchema },
  fetch_url_markdown: { name: "fetch_url_markdown", description: "Extract clean markdown from a web page", parameters: fetchUrlMarkdownSchema },
};

export const toolNames = Object.keys(tools);

// ─── Schema JSON Generator (for Legacy Prompts) ──────────────────────────────
export function getToolSchemaJSON(name: string): string {
  const tool = tools[name];
  if (!tool) return JSON.stringify({ error: "Unknown tool" });
  
  const shape = (tool.parameters as z.ZodObject<Record<string, z.ZodTypeAny>>).shape;
  const fields: Record<string, string> = {};
  const defaults: Record<string, string> = {};
  
  for (const [key, val] of Object.entries(shape)) {
    fields[key] = (val as any).description || "string";
    if (val instanceof z.ZodDefault) {
      defaults[key] = String((val as any)._def.defaultValue);
    }
  }
  
  const requiredKeys = Object.keys(fields).filter((k) => !(k in defaults));
  const result: Record<string, unknown> = { ...fields };
  if (requiredKeys.length > 0) result.required = requiredKeys;
  if (Object.keys(defaults).length > 0) result.defaults = defaults;
  
  return JSON.stringify(result, null, 2);
}

// ─── Tool Execution (Delegated to MCP Client) ────────────────────────────────
export async function runTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const tool = tools[name];
  if (!tool) return { ok: false, data: null, error: `Unknown tool: ${name}` };
  
  // 1. Validate locally with Zod
  const parsed = tool.parameters.safeParse(args);
  if (!parsed.success) {
    return { ok: false, data: null, error: `Validation: ${parsed.error.issues.map((i: any) => i.message).join(", ")}` };
  }

  // 2. Execute remotely via NitroStack MCP Server
  try {
    const result = await mcpClient.callTool({
      name,
      arguments: parsed.data,
      metadata: { sessionId: "nextjs-frontend-session" }
    });
    
    // Normalize MCP response to our ToolResult format
    if ((result as any).status === 'success') {
      return { ok: true, data: (result as any).data };
    } else {
      return { ok: false, data: null, error: (result as any).error || "Tool execution failed" };
    }
  } catch (err) {
    return { ok: false, data: null, error: `Execution failed: ${err instanceof Error ? err.message : "unknown"}` };
  }
}