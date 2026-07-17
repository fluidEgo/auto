/**
 * Myth Pipeline — ReAct Loop with Legacy Fallback (NitroStack Compatible)
 *
 * Two execution paths:
 *   1. NATIVE (preferred): Single /v1/chat/completions call with tools array.
 *      The model emits tool_calls natively. ReAct loop executes tools
 *      and feeds results back until the model produces a final answer.
 *   2. LEGACY (fallback): Original 4-step pipeline (Route → Extract → Execute → Synthesize)
 *      for models that don't support native tool calling. Triggered automatically
 *      when /v1/ returns 404 or the model never emits tool_calls.
 *
 * Phase 2 additions:
 *   - Schema string-matching guardrail (rejects placeholder-bleed args)
 *   - ReAct self-reflection via the model's own tool/no-tool decision
 *   - Max 5 iterations to prevent infinite loops
 *   - NitroStack MCP integration for safe, mediated, and idempotent tool execution
 */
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
    type: "debug" | "token" | "done" | "mediation_required";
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
    payload?: {
        toolName: string;
        args: Record<string, unknown>;
        metadata?: Record<string, unknown>;
        reason?: string;
    };
}
export declare function runPipeline(baseUrl: string, model: string, userMessage: string): AsyncGenerator<PipelineEvent>;
//# sourceMappingURL=retrieval.tools.d.ts.map