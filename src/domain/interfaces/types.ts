import type { V1Message } from '../agent/ollama';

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
  type: "debug" | "token" | "done" | "suspend";
  debug?: DebugStep;
  token?: string;
  suspendPayload?: unknown;
  result?: {
    response: string;
    toolUsed: string | null;
    toolArgs: Record<string, unknown> | null;
    toolResult: unknown;
    debugLog: DebugStep[];
    error?: string;
  };
}

export interface RehydrationContext {
  baseUrl: string;
  model: string;
  messages: V1Message[];          // full conversation history up to suspension
  lastToolCallId?: string;        // the tool_call_id the mediation result maps to
  lastToolName?: string;
}

export interface MediationEntry {
  resolve: (decision: any) => void;
  payloadHash: string;
  expiresAt: number;
  context?: RehydrationContext;   // stored for edge-native stream rehydration
  rawPayload: unknown;            // original payload for audit log extraction
}
