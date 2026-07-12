/**
 * Ollama Client
 *
 * Thin wrapper around the Ollama REST API.
 * No simulation mode — if Ollama isn't reachable, calls fail with clear errors.
 */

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