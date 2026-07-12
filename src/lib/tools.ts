/**
 * Tool Definitions
 *
 * Simple tool registry with Zod validation. Each tool has a name,
 * description, parameter schema, and an executor function.
 * Designed for the 4-step Tool-RAG pipeline.
 */

import { z } from "zod";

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

// ─── Tool: get_weather ───────────────────────────────────────────────────────

const WeatherArgs = z.object({
  location: z
    .string()
    .min(1)
    .max(100)
    .describe("City name or location, e.g. 'Tokyo', 'New York'"),
});

const weatherTool: ToolDef = {
  name: "get_weather",
  description: "Get current weather for a location",
  parameters: WeatherArgs,
  execute: async (args) => {
    const { location } = WeatherArgs.parse(args);
    const db: Record<
      string,
      { temp: number; humidity: number; condition: string; wind: string }
    > = {
      tokyo: { temp: 28, humidity: 65, condition: "Partly Cloudy", wind: "NE 12 km/h" },
      "new york": { temp: 22, humidity: 55, condition: "Sunny", wind: "SW 8 km/h" },
      london: { temp: 16, humidity: 78, condition: "Light Rain", wind: "W 20 km/h" },
      beijing: { temp: 31, humidity: 70, condition: "Hazy Sunshine", wind: "S 6 km/h" },
      paris: { temp: 20, humidity: 60, condition: "Clear", wind: "N 10 km/h" },
      sydney: { temp: 14, humidity: 72, condition: "Overcast", wind: "SE 15 km/h" },
    };
    const match = db[location.toLowerCase()];
    if (match) {
      return {
        ok: true,
        data: {
          location,
          temperature: `${match.temp}°C`,
          humidity: `${match.humidity}%`,
          condition: match.condition,
          wind: match.wind,
        },
      };
    }
    return {
      ok: true,
      data: {
        location,
        temperature: `${Math.floor(Math.random() * 20 + 10)}°C`,
        humidity: `${Math.floor(Math.random() * 40 + 40)}%`,
        condition: ["Sunny", "Cloudy", "Partly Cloudy", "Clear"][
          Math.floor(Math.random() * 4)
        ],
        wind: `${["N", "S", "E", "W"][Math.floor(Math.random() * 4)]} ${Math.floor(Math.random() * 20 + 5)} km/h`,
      },
    };
  },
};

// ─── Tool: search_knowledge_base ─────────────────────────────────────────────

const SearchArgs = z.object({
  query: z.string().min(1).max(500).describe("Search query to look up in the knowledge base"),
});

const searchTool: ToolDef = {
  name: "search_knowledge_base",
  description: "Search internal knowledge base for information",
  parameters: SearchArgs,
  execute: async (args) => {
    const { query } = SearchArgs.parse(args);
    const q = query.toLowerCase();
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
          "Qwen-3B-Instruct excels at single-turn classification and structured output tasks. It performs best when prompts are under 100 tokens and the output format is constrained.",
        relevance: 0,
      },
      {
        title: "MCP Protocol Overview",
        excerpt:
          "The Model Context Protocol (MCP) provides a standardized way for LLM agents to discover and invoke tools. Tools are described with JSON Schema and invoked via a request/response pattern.",
        relevance: 0,
      },
      {
        title: "Context Window Management for SLMs",
        excerpt:
          "Effective context management for small language models includes: limiting system prompts, using semantic routing for tool selection, pruning transcript observations, and capping total context.",
        relevance: 0,
      },
    ];
    const keywords = q.split(/\s+/).filter((w) => w.length > 2);
    kb.forEach((entry) => {
      const text = `${entry.title} ${entry.excerpt}`.toLowerCase();
      entry.relevance = keywords.reduce(
        (score, kw) => score + (text.includes(kw) ? 1 : 0),
        0
      );
    });
    const results = kb
      .sort((a, b) => b.relevance - a.relevance)
      .slice(0, 2)
      .map(({ title, excerpt, relevance }) => ({ title, excerpt, relevance }));
    return { ok: true, data: { query, results } };
  },
};

// ─── Tool: calculate_math ────────────────────────────────────────────────────

const MathArgs = z.object({
  expression: z
    .string()
    .min(1)
    .max(200)
    .describe("Math expression, e.g. '2 + 3 * 4' or 'sqrt(144)'"),
});

const mathTool: ToolDef = {
  name: "calculate_math",
  description: "Evaluate a mathematical expression",
  parameters: MathArgs,
  execute: async (args) => {
    const { expression } = MathArgs.parse(args);
    let safe = expression
      .replace(/sqrt\(/g, "Math.sqrt(")
      .replace(/sin\(/g, "Math.sin(")
      .replace(/cos\(/g, "Math.cos(")
      .replace(/tan\(/g, "Math.tan(")
      .replace(/log\(/g, "Math.log(")
      .replace(/abs\(/g, "Math.abs(")
      .replace(/pow\(/g, "Math.pow(")
      .replace(/pi/gi, "Math.PI")
      .replace(/\^/g, "**");
    // Reject anything that isn't safe math
    if (/[^0-9+\-*/().Math,sqrtinpowlgotabs ePI]/.test(safe)) {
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
              ? parseFloat(result.toFixed(10))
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

// ─── Registry ────────────────────────────────────────────────────────────────

export const tools: Record<string, ToolDef> = {
  get_weather: weatherTool,
  search_knowledge_base: searchTool,
  calculate_math: mathTool,
};

export const toolNames = Object.keys(tools);

/** Compact list for routing prompt — names + 1-line descriptions */
export function getToolListForRouting(): string {
  return Object.values(tools)
    .map((t) => `- ${t.name}: ${t.description}`)
    .join("\n");
}

/** Full schema JSON for one tool (JIT injection into extraction prompt) */
export function getToolSchemaJSON(name: string): string {
  const tool = tools[name];
  if (!tool) return JSON.stringify({ error: "Unknown tool" });
  const shape = (tool.parameters as z.ZodObject<Record<string, z.ZodTypeAny>>)
    .shape;
  const fields: Record<string, string> = {};
  for (const [key, val] of Object.entries(shape)) {
    fields[key] = (val as z.ZodString).description || "string";
  }
  return JSON.stringify(
    {
      tool: tool.name,
      description: tool.description,
      parameters: fields,
      required: Object.keys(fields),
    },
    null,
    2
  );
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