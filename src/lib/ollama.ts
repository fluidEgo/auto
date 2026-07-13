/**
 * Ollama Client
 *
 * Dual-endpoint support:
 *   - /api/chat        — Ollama native (legacy fallback)
 *   - /v1/chat/completions — OpenAI-compatible with native tool calling
 *
 * No simulation mode — if Ollama isn't reachable, calls fail with clear errors.
 */

import type { ChatCompletionResult, OpenAIToolDefinition, ToolCall } from "./tool-schemas";

export interface OllamaModel {
  name: string;
  size?: number;
}

/** Check if Ollama is reachable (3s timeout) */
export async function checkHealth(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** List all models from Ollama */
export async function listModels(baseUrl: string): Promise<OllamaModel[]> {
  const res = await fetch(`${baseUrl}/api/tags`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Ollama ${res.status}: ${text || res.statusText}`);
  }
  const data = await res.json();
  return (data.models || []).map((m: { name: string; size?: number }) => ({
    name: m.name,
    size: m.size,
  }));
}

/** Non-streaming chat completion */
export async function chat(
  baseUrl: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  opts?: { temperature?: number; numPredict?: number }
): Promise<string> {
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      stream: false,
      options: {
        temperature: opts?.temperature ?? 0.1,
        num_predict: opts?.numPredict ?? 256,
      },
    }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Ollama chat ${res.status}: ${text || res.statusText}`);
  }
  const data = await res.json();
  return data.message?.content?.trim() || "";
}

/** Streaming chat completion — yields token strings */
export async function* chatStream(
  baseUrl: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  opts?: { temperature?: number; numPredict?: number }
): AsyncGenerator<string> {
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      stream: true,
      options: {
        temperature: opts?.temperature ?? 0.1,
        num_predict: opts?.numPredict ?? 512,
      },
    }),
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    throw new Error(`Ollama stream ${res.status}: ${text || res.statusText}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() || "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed.message?.content) yield parsed.message.content;
        if (parsed.done) return;
      } catch {
        /* skip malformed */
      }
    }
  }
}

// ─── OpenAI-Compatible Endpoint ──────────────────────────────────────────────

/** Message format for the /v1/ chat completions endpoint */
export interface V1Message {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

/**
 * Non-streaming chat completion via /v1/chat/completions.
 * Supports native tool calling (tools array).
 * Returns { unsupported: true } when the endpoint is unavailable (404).
 */
export async function chatCompletion(
  baseUrl: string,
  model: string,
  messages: V1Message[],
  opts?: {
    temperature?: number;
    numPredict?: number;
    tools?: OpenAIToolDefinition[];
  }
): Promise<ChatCompletionResult> {
  const body: Record<string, unknown> = {
    model,
    messages,
    stream: false,
  };

  // Ollama-specific options
  const ollamaOpts: Record<string, unknown> = {
    temperature: opts?.temperature ?? 0.1,
    num_predict: opts?.numPredict ?? 1024,
  };
  // Disable chain-of-thought for routing/tool-calling turns to save latency
  // (only works on models that support it, silently ignored otherwise)
  body.options = ollamaOpts;

  // Attach tools if provided
  if (opts?.tools && opts.tools.length > 0) {
    body.tools = opts.tools;
  }

  try {
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000), // ReAct loops need longer timeout
    });

    // Endpoint not available → signal caller to fall back
    if (res.status === 404) {
      console.log("[OLLAMA] /v1/chat/completions returned 404 — falling back to legacy");
      return { content: null, toolCalls: null, unsupported: true };
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`/v1/chat/completions ${res.status}: ${text || res.statusText}`);
    }

    const data = await res.json();
    const message = data.choices?.[0]?.message;

    if (!message) {
      return { content: "", toolCalls: null, unsupported: false };
    }

    // Parse tool_calls from response
    const toolCalls: ToolCall[] | null = message.tool_calls?.length
      ? message.tool_calls.map((tc: { id: string; type: string; function: { name: string; arguments: string } }) => ({
          id: tc.id,
          type: "function" as const,
          function: {
            name: tc.function.name,
            arguments: tc.function.arguments,
          },
        }))
      : null;

    return {
      content: (message.content as string)?.trim() || null,
      toolCalls,
      unsupported: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Network-level errors also trigger fallback
    if (msg.includes("fetch") || msg.includes("ECONNREFUSED") || msg.includes("404")) {
      console.log("[OLLAMA] /v1/ endpoint unreachable — falling back to legacy");
      return { content: null, toolCalls: null, unsupported: true };
    }
    throw err;
  }
}

/**
 * Streaming chat completion via /v1/chat/completions with full message history.
 * Used for the final ReAct synthesis turn where we want token-by-token streaming.
 * Falls back to emitting the full text at once if streaming fails.
 */
export async function* chatStreamMessages(
  baseUrl: string,
  model: string,
  messages: V1Message[],
  opts?: { temperature?: number; numPredict?: number }
): AsyncGenerator<string> {
  const body: Record<string, unknown> = {
    model,
    messages,
    stream: true,
    options: {
      temperature: opts?.temperature ?? 0.1,
      num_predict: opts?.numPredict ?? 1024,
    },
  };

  try {
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok || !res.body) {
      // Fallback: use legacy streaming endpoint
      const sysMsg = messages.find((m) => m.role === "system");
      const userMsg = messages[messages.length - 1];
      if (sysMsg?.content && userMsg?.content) {
        yield* chatStream(baseUrl, model, sysMsg.content, userMsg.content, opts);
      }
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() || "";

      for (const line of lines) {
        if (!line.trim() || line.trim() === "data: [DONE]") continue;
        if (!line.startsWith("data: ")) continue;
        try {
          const parsed = JSON.parse(line.slice(6));
          const delta = parsed.choices?.[0]?.delta;
          if (delta?.content) yield delta.content;
        } catch {
          /* skip malformed */
        }
      }
    }
  } catch {
    // If streaming fails, try legacy
    const sysMsg = messages.find((m) => m.role === "system");
    const userMsg = messages[messages.length - 1];
    if (sysMsg?.content && userMsg?.content) {
      yield* chatStream(baseUrl, model, sysMsg.content, userMsg.content, opts);
    }
  }
}