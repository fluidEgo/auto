/**
 * Static Tool Registry
 * ====================
 * Defines all banking tool schemas in Zod format for use by:
 *   1. The legacy 4-step pipeline (schema guardrail + extraction prompts)
 *   2. tool-schemas.ts (converts to OpenAI function-calling format)
 *
 * These are kept in sync with mcp-server/src/modules/banking/banking.schemas.ts.
 * The pipeline itself dynamically fetches live tool definitions from the MCP
 * server via `getToolDefinitions()`. This static registry is used as a fallback
 * for the legacy pipeline's extraction and guardrail logic.
 */

import { z } from "zod";

// ─── Tool Registry Interface ──────────────────────────────────────────────────

export interface ToolDefinition {
  description: string;
  parameters: z.ZodObject<Record<string, z.ZodTypeAny>>;
}

// ─── Banking Tool Schemas ─────────────────────────────────────────────────────

export const tools: Record<string, ToolDefinition> = {
  transfer_funds: {
    description: "Transfer funds between two accounts.",
    parameters: z.object({
      sourceAccount: z.string().optional()
        .describe("Source account number. Do not invent, guess, or pad this value. If unknown, leave this blank."),
      destinationAccount: z.string().optional()
        .describe("Destination account number. Do not invent, guess, or pad this value. If unknown, leave this blank."),
      amount: z.number().optional()
        .describe("Transfer amount in USD."),
    }),
  },

  update_credit_limit: {
    description: "Update the credit limit for an account.",
    parameters: z.object({
      accountNumber: z.string().optional()
        .describe("Account number. Do not invent, guess, or pad this value. If unknown, leave this blank."),
      newLimit: z.number().optional()
        .describe("The new credit limit amount in USD."),
    }),
  },

  get_transaction_history: {
    description: "Get transaction history for an account.",
    parameters: z.object({
      accountNumber: z.string().optional()
        .describe("Account number. Do not invent, guess, or pad this value. If unknown, leave this blank."),
    }),
  },

  check_loan_eligibility: {
    description: "Check if an account is eligible for a loan.",
    parameters: z.object({
      accountNumber: z.string().optional()
        .describe("Account number. Do not invent, guess, or pad this value. If unknown, leave this blank."),
      loanAmount: z.number().optional()
        .describe("Requested loan amount in USD."),
    }),
  },
};

/** Ordered list of all tool names. */
export const toolNames = Object.keys(tools);

// ─── Schema Serializer ────────────────────────────────────────────────────────

/**
 * Serialize a tool's Zod schema to a compact JSON string suitable for
 * injection into legacy extraction prompts.
 * Returns an empty string if the tool is unknown.
 */
export function getToolSchemaJSON(toolName: string): string {
  const tool = tools[toolName];
  if (!tool) return "";

  const shape = tool.parameters.shape;
  const fields: Record<string, { type: string; description: string }> = {};

  for (const [key, val] of Object.entries(shape)) {
    const zodVal = val as z.ZodTypeAny;
    const rawDef = zodVal._def as { typeName?: string; description?: string } | undefined;
    const typeName = rawDef?.typeName ?? "";
    const description = (zodVal as { description?: string }).description ?? "";

    let type = "string";
    if (typeName === "ZodNumber") type = "number";

    fields[key] = { type, description };
  }

  return JSON.stringify(fields, null, 2);
}
