/**
 * Tool Schema Converter — Zod → OpenAI Function Calling Format
 *
 * Converts the 11 tool definitions from internal Zod schemas to the
 * OpenAI-compatible `tools` array format expected by /v1/chat/completions.
 *
 * Each tool becomes:
 * {
 *   type: "function",
 *   function: {
 *     name: "web_search",
 *     description: "Search the internet for current information",
 *     parameters: {
 *       type: "object",
 *       properties: { query: { type: "string", description: "..." } },
 *       required: ["query"]
 *     }
 *   }
 * }
 */

import { z } from "zod";
import { tools, toolNames } from "./tools";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface OpenAIToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, { type: string; description: string; enum?: string[] }>;
      required: string[];
    };
  };
}

export interface ToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface ChatCompletionResult {
  content: string | null;
  toolCalls: ToolCall[] | null;
  /** true when /v1/ endpoint is unavailable (triggers legacy fallback) */
  unsupported: boolean;
}

// ─── Zod → JSON Schema type mapping ──────────────────────────────────────────

function zodToJsonType(val: z.ZodTypeAny): "string" | "number" {
  const raw = val as unknown as { _def?: { typeName?: string; innerType?: z.ZodTypeAny } };
  const def = raw._def;
  if (!def) return "string";

  const tn = def.typeName || "";

  // Direct number
  if (tn === "ZodNumber") return "number";

  // Coerce wrapper (z.coerce.number() in Zod v4)
  if (tn === "ZodCoerce" && def.innerType) {
    const innerRaw = def.innerType as unknown as { _def?: { typeName?: string } };
    return innerRaw._def?.typeName === "ZodNumber" ? "number" : "string";
  }

  // Default wrapper (z.string().default("x"))
  if (tn === "ZodDefault" && def.innerType) {
    return zodToJsonType(def.innerType);
  }

  // Pipeline (another possible coerce representation)
  if (tn === "ZodPipeline") return "string";

  return "string";
}

// ─── Converter ───────────────────────────────────────────────────────────────

/** Build the full OpenAI tools array from all registered tools. */
export function getToolDefinitions(): OpenAIToolDefinition[] {
  return toolNames.map((name) => {
    const tool = tools[name];
    const shape = (
      tool.parameters as z.ZodObject<Record<string, z.ZodTypeAny>>
    ).shape;

    const properties: Record<
      string,
      { type: string; description: string; enum?: string[] }
    > = {};
    const required: string[] = [];

    for (const [key, val] of Object.entries(shape)) {
      const rawVal = val as unknown as { description?: string; _def?: { values?: string[] } };
      const desc = rawVal.description || "";
      const jsonType = zodToJsonType(val);
      const entry: { type: string; description: string; enum?: string[] } = {
        type: jsonType,
        description: desc,
      };

      // Extract enum values (e.g., language: z.enum(["python", "javascript"]))
      const valDef = rawVal._def;
      if (valDef?.values && Array.isArray(valDef.values)) {
        entry.enum = valDef.values;
      }

      properties[key] = entry;

      // Required = not wrapped in z.default()
      if (!(val instanceof z.ZodDefault)) {
        required.push(key);
      }
    }

    return {
      type: "function" as const,
      function: {
        name,
        description: tool.description,
        parameters: {
          type: "object" as const,
          properties,
          required,
        },
      },
    };
  });
}