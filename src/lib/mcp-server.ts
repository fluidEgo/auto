/**
 * MCP Server — Tool Definitions
 *
 * Implements the NitroStack tool pattern using Zod for schema validation.
 * Each tool is registered with a name, description, Zod schema, and executor.
 * The agent pipeline fetches only the selected tool's schema JIT.
 *
 * In production, these would be exposed via MCP stdio/SSE transport.
 * Here they are called directly for the MVP.
 */

import { z } from "zod";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ToolDefinition {
  name: string;
  description: string;       // 1-sentence description for routing
  detailedDescription: string;
  inputSchema: z.ZodTypeAny;
  executor: (args: Record<string, unknown>) => Promise<ToolResult>;
}

export interface ToolResult {
  success: boolean;
  data: unknown;
  error?: string;
  durationMs?: number;
}

// ─── Tool: get_weather ───────────────────────────────────────────────────────

const weatherSchema = z.object({
  location: z
    .string()
    .min(1)
    .describe("City name or location, e.g. 'Tokyo', 'New York', 'London'"),
});

const getWeatherTool: ToolDefinition = {
  name: "get_weather",
  description: "Get current weather for a location.",
  detailedDescription:
    "Retrieves the current weather conditions including temperature, humidity, and conditions for a given location.",
  inputSchema: weatherSchema,
  executor: async (args) => {
    const start = Date.now();
    try {
      const parsed = weatherSchema.parse(args);
      // Simulated weather data — in production, call a real weather API
      const weatherDB: Record<string, { temp: number; humidity: number; condition: string; wind: string }> = {
        tokyo:      { temp: 28, humidity: 65, condition: "Partly Cloudy", wind: "NE 12 km/h" },
        "new york": { temp: 22, humidity: 55, condition: "Sunny", wind: "SW 8 km/h" },
        london:     { temp: 16, humidity: 78, condition: "Light Rain", wind: "W 20 km/h" },
        beijing:    { temp: 31, humidity: 70, condition: "Hazy Sunshine", wind: "S 6 km/h" },
        paris:      { temp: 20, humidity: 60, condition: "Clear", wind: "N 10 km/h" },
        sydney:     { temp: 14, humidity: 72, condition: "Overcast", wind: "SE 15 km/h" },
      };

      const key = parsed.location.toLowerCase();
      const match = weatherDB[key];
      if (match) {
        return {
          success: true,
          data: {
            location: parsed.location,
            temperature: `${match.temp}°C`,
            humidity: `${match.humidity}%`,
            condition: match.condition,
            wind: match.wind,
          },
          durationMs: Date.now() - start,
        };
      }

      return {
        success: true,
        data: {
          location: parsed.location,
          temperature: `${Math.floor(Math.random() * 20 + 10)}°C`,
          humidity: `${Math.floor(Math.random() * 40 + 40)}%`,
          condition: ["Sunny", "Cloudy", "Partly Cloudy", "Clear"][Math.floor(Math.random() * 4)],
          wind: `${["N", "S", "E", "W"][Math.floor(Math.random() * 4)]} ${Math.floor(Math.random() * 20 + 5)} km/h`,
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: err instanceof Error ? err.message : "Invalid arguments",
        durationMs: Date.now() - start,
      };
    }
  },
};

// ─── Tool: search_knowledge_base ─────────────────────────────────────────────

const searchSchema = z.object({
  query: z
    .string()
    .min(1)
    .describe("Search query to look up in the knowledge base"),
});

const searchKnowledgeBaseTool: ToolDefinition = {
  name: "search_knowledge_base",
  description: "Search internal knowledge base for information.",
  detailedDescription:
    "Searches a curated knowledge base for articles, documentation, and reference material. Returns the most relevant excerpts.",
  inputSchema: searchSchema,
  executor: async (args) => {
    const start = Date.now();
    try {
      const parsed = searchSchema.parse(args);
      const q = parsed.query.toLowerCase();

      // Simulated knowledge base
      const kb: Array<{ title: string; excerpt: string; relevance: number }> = [
        {
          title: "Tool-RAG Architecture for SLMs",
          excerpt:
            "Small Language Models (under 10B params) can function as autonomous agents when using Tool-RAG — injecting only the relevant tool schema just-in-time rather than bloating the system prompt with all available tools.",
          relevance: 0,
        },
        {
          title: "State Machine Agent Patterns",
          excerpt:
            "A state machine with discrete stages (Route, Extract, Execute, Synthesize) keeps each LLM call focused and minimal, preventing context degradation in 3B-scale models.",
          relevance: 0,
        },
        {
          title: "Qwen-3B-Instruct Capabilities",
          excerpt:
            "Qwen-3B-Instruct excels at single-turn classification and structured output tasks. It performs best when prompts are under 100 tokens and the output format is constrained (e.g., JSON, single-label classification).",
          relevance: 0,
        },
        {
          title: "MCP Protocol Overview",
          excerpt:
            "The Model Context Protocol (MCP) provides a standardized way for LLM agents to discover and invoke tools. Tools are described with JSON Schema and invoked via a request/response pattern.",
          relevance: 0,
        },
        {
          title: "NitroStack Safety Architecture",
          excerpt:
            "NitroStack enforces safety at the protocol level through idempotency keys, mediation gates, and loop detection. These mechanisms cannot be bypassed by prompt injection or LLM hallucination.",
          relevance: 0,
        },
        {
          title: "Context Window Management for SLMs",
          excerpt:
            "Effective context management for small language models includes: limiting system prompts, using semantic routing for tool selection, pruning transcript observations, and capping total context at 6000 characters.",
          relevance: 0,
        },
      ];

      // Simple keyword scoring
      const keywords = q.split(/\s+/).filter((w) => w.length > 2);
      kb.forEach((entry) => {
        const text = `${entry.title} ${entry.excerpt}`.toLowerCase();
        entry.relevance = keywords.reduce((score, kw) => {
          return score + (text.includes(kw) ? 1 : 0);
        }, 0);
      });

      const results = kb
        .sort((a, b) => b.relevance - a.relevance)
        .slice(0, 2)
        .map(({ title, excerpt, relevance }) => ({ title, excerpt, relevance }));

      return {
        success: true,
        data: { query: parsed.query, results },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: err instanceof Error ? err.message : "Invalid arguments",
        durationMs: Date.now() - start,
      };
    }
  },
};

// ─── Tool: calculate_math ────────────────────────────────────────────────────

const mathSchema = z.object({
  expression: z
    .string()
    .min(1)
    .describe("Mathematical expression to evaluate, e.g. '2 + 3 * 4' or 'sqrt(144)'"),
});

const calculateMathTool: ToolDefinition = {
  name: "calculate_math",
  description: "Evaluate a mathematical expression.",
  detailedDescription:
    "Safely evaluates mathematical expressions including basic arithmetic, powers, roots, and common math functions. Returns the numeric result.",
  inputSchema: mathSchema,
  executor: async (args) => {
    const start = Date.now();
    try {
      const parsed = mathSchema.parse(args);
      const expr = parsed.expression
        .replace(/sqrt\(/g, "Math.sqrt(")
        .replace(/sin\(/g, "Math.sin(")
        .replace(/cos\(/g, "Math.cos(")
        .replace(/tan\(/g, "Math.tan(")
        .replace(/log\(/g, "Math.log(")
        .replace(/abs\(/g, "Math.abs(")
        .replace(/pow\(/g, "Math.pow(")
        .replace(/pi/gi, "Math.PI")
        .replace(/\^/g, "**");

      // Only allow safe characters
      if (/[^0-9+\-*/().Math,sqrtinpowlgotabs ePIE]/.test(expr)) {
        return {
          success: false,
          data: null,
          error: "Expression contains disallowed characters",
          durationMs: Date.now() - start,
        };
      }

      const result = new Function(`"use strict"; return (${expr})`)();

      return {
        success: true,
        data: {
          expression: parsed.expression,
          result: typeof result === "number" ? parseFloat(result.toFixed(10)) : String(result),
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `Failed to evaluate expression: ${err instanceof Error ? err.message : "Unknown error"}`,
        durationMs: Date.now() - start,
      };
    }
  },
};

// ─── Tool Registry ───────────────────────────────────────────────────────────

export const toolRegistry: Record<string, ToolDefinition> = {
  get_weather: getWeatherTool,
  search_knowledge_base: searchKnowledgeBaseTool,
  calculate_math: calculateMathTool,
};

export const toolList = Object.values(toolRegistry);

/**
 * Returns a compact routing manifest — only names + 1-sentence descriptions.
 * This is what gets injected into the routing LLM call.
 */
export function getRoutingManifest(): string {
  return toolList.map((t) => `- ${t.name}: ${t.description}`).join("\n");
}

/**
 * Returns the full Zod JSON schema for a specific tool.
 * Used for JIT schema injection in the extraction step.
 */
export function getToolSchema(toolName: string): z.ZodTypeAny | null {
  return toolRegistry[toolName]?.inputSchema ?? null;
}

/**
 * Execute a tool by name with validated arguments.
 */
export async function executeTool(
  toolName: string,
  args: Record<string, unknown>
): Promise<ToolResult> {
  const tool = toolRegistry[toolName];
  if (!tool) {
    return { success: false, data: null, error: `Tool not found: ${toolName}` };
  }

  // Validate args against Zod schema
  const result = tool.inputSchema.safeParse(args);
  if (!result.success) {
    return {
      success: false,
      data: null,
      error: `Validation error: ${result.error.issues.map((i) => i.message).join(", ")}`,
    };
  }

  return tool.executor(result.data as Record<string, unknown>);
}

/**
 * Get a tool's Zod schema as a JSON string for LLM injection.
 */
export function getToolSchemaAsJson(toolName: string): string {
  const tool = toolRegistry[toolName];
  if (!tool) return "";

  // Convert Zod schema to a readable format for the LLM
  const schema = tool.inputSchema;
  const shape = (schema as z.ZodObject<Record<string, z.ZodTypeAny>>).shape;
  if (!shape) return JSON.stringify({ error: "Complex schema" });

  const fields: Record<string, string> = {};
  for (const [key, val] of Object.entries(shape)) {
    const desc = (val as z.ZodString).description || "string";
    fields[key] = desc;
  }

  return JSON.stringify(
    {
      tool: tool.name,
      description: tool.detailedDescription,
      parameters: fields,
      required: Object.keys(fields),
    },
    null,
    2
  );
}