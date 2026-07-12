/**
 * LLM Client — Ollama Interface for Qwen-3B-Instruct
 *
 * Provides a thin wrapper around the Ollama REST API.
 * Falls back to a simulation mode when Ollama is not reachable,
 * allowing the full pipeline to be demonstrated in any environment.
 */

export interface LLMConfig {
  baseUrl: string;
  model: string;
  temperature: number;
  timeoutMs: number;
}

export const DEFAULT_CONFIG: LLMConfig = {
  baseUrl: process.env.OLLAMA_BASE_URL || "http://localhost:11434",
  model: process.env.OLLAMA_MODEL || "qwen2.5:3b",
  temperature: 0.1,
  timeoutMs: 30000,
};

let useSimulation = false;

// ─── Model Registry ──────────────────────────────────────────────────────────

/** Preset models available when Ollama is offline (for simulation + UI picker) */
const SIMULATION_MODELS = [
  { id: "qwen2.5:3b", name: "Qwen 2.5 3B", size: "3B", tag: "recommended" },
  { id: "qwen2.5:7b", name: "Qwen 2.5 7B", size: "7B", tag: null },
  { id: "deepseek-r1:1.5b", name: "DeepSeek R1 1.5B", size: "1.5B", tag: null },
  { id: "llama3.2:3b", name: "Llama 3.2 3B", size: "3B", tag: null },
  { id: "gemma2:2b", name: "Gemma 2 2B", size: "2B", tag: null },
  { id: "phi4:14b", name: "Phi-4 14B", size: "14B", tag: null },
];

export interface ModelInfo {
  id: string;
  name: string;
  size?: string;
  tag?: string | null;
}

/** Fetch the list of models from Ollama (live) or return presets (simulation) */
export async function listModels(config: LLMConfig = DEFAULT_CONFIG): Promise<ModelInfo[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`${config.baseUrl}/api/tags`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return SIMULATION_MODELS;
    const data = await res.json();
    if (!Array.isArray(data.models)) return SIMULATION_MODELS;
    return data.models.map((m: { name: string; size?: number }) => ({
      id: m.name,
      name: m.name,
      size: m.size ? `${(m.size / 1e9).toFixed(1)}B` : undefined,
      tag: null,
    }));
  } catch {
    return SIMULATION_MODELS;
  }
}

/** Build an LLMConfig that overrides just the model */
export function configWithModel(model: string): LLMConfig {
  return {
    ...DEFAULT_CONFIG,
    model,
  };
}

/**
 * Check if Ollama is reachable
 */
export async function checkOllamaAvailable(config: LLMConfig = DEFAULT_CONFIG): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`${config.baseUrl}/api/tags`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

/** Reset simulation flag so the next call retries Ollama */
export function resetSimulationFlag() {
  useSimulation = false;
}

/**
 * Non-streaming LLM call to Ollama
 */
export async function callLLM(
  prompt: string,
  system: string,
  config: LLMConfig = DEFAULT_CONFIG
): Promise<string> {
  if (useSimulation) {
    return simulateLLM(prompt, system);
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);

    const res = await fetch(`${config.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
        stream: false,
        options: {
          temperature: config.temperature,
          num_predict: 256,
        },
      }),
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!res.ok) {
      useSimulation = true;
      return simulateLLM(prompt, system);
    }

    const data = await res.json();
    return data.message?.content?.trim() || "";
  } catch {
    useSimulation = true;
    return simulateLLM(prompt, system);
  }
}

/**
 * Streaming LLM call to Ollama — yields tokens
 */
export async function* streamLLM(
  prompt: string,
  system: string,
  config: LLMConfig = DEFAULT_CONFIG
): AsyncGenerator<string> {
  if (useSimulation) {
    const response = await simulateLLM(prompt, system);
    // Simulate streaming by yielding word by word
    const words = response.split(" ");
    for (const word of words) {
      yield word + " ";
      await new Promise((r) => setTimeout(r, 30));
    }
    return;
  }

  try {
    const res = await fetch(`${config.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
        stream: true,
        options: {
          temperature: config.temperature,
          num_predict: 512,
        },
      }),
    });

    if (!res.ok || !res.body) {
      useSimulation = true;
      const response = await simulateLLM(prompt, system);
      yield response;
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const parsed = JSON.parse(line);
          if (parsed.message?.content) {
            yield parsed.message.content;
          }
          if (parsed.done) return;
        } catch {
          // skip malformed lines
        }
      }
    }
  } catch {
    useSimulation = true;
    const response = await simulateLLM(prompt, system);
    yield response;
  }
}

// ─── Simulation Mode ─────────────────────────────────────────────────────────

/**
 * Intelligent simulation that parses the system prompt to understand
 * what kind of response is expected, then generates plausible output.
 */
async function simulateLLM(prompt: string, system: string): Promise<string> {
  await new Promise((r) => setTimeout(r, 150 + Math.random() * 200));

  // Step 1: Routing
  if (system.includes("CLASSIFY") || system.includes("TOOL:") || system.includes("DIRECT_ANSWER")) {
    return simulateRouting(prompt);
  }

  // Step 2: Parameter extraction
  if (system.includes("EXTRACT") || system.includes("JSON") || system.includes("arguments")) {
    return simulateExtraction(prompt);
  }

  // Step 3: Synthesis (general response)
  return simulateSynthesis(prompt);
}

function simulateRouting(prompt: string): string {
  const lower = prompt.toLowerCase();

  if (lower.includes("weather") || lower.includes("temperature") || lower.includes("rain") || lower.includes("sunny")) {
    return "TOOL: get_weather";
  }
  if (lower.includes("search") || lower.includes("knowledge") || lower.includes("what is") || lower.includes("explain") || lower.includes("how does") || lower.includes("tell me about")) {
    return "TOOL: search_knowledge_base";
  }
  if (lower.includes("calculate") || lower.includes("math") || lower.includes("compute") || lower.includes("sqrt") || lower.includes("plus") || lower.includes("minus") || lower.includes("multiply") || lower.includes("divide") || /\d+\s*[\+\-\*\/\^]\s*\d+/.test(lower)) {
    return "TOOL: calculate_math";
  }
  if (/\d+\s*[\+\-\*\/\^]\s*\d+/.test(prompt) || /^\s*[\d\s\+\-\*\/\(\)\.\^sqrtpiePI]+$/.test(prompt.trim())) {
    return "TOOL: calculate_math";
  }

  return "DIRECT_ANSWER";
}

function simulateExtraction(prompt: string): string {
  const lower = prompt.toLowerCase();

  if (lower.includes("weather") || lower.includes("temperature")) {
    // Extract location
    const locations = ["Tokyo", "New York", "London", "Beijing", "Paris", "Sydney", "Shanghai", "San Francisco"];
    for (const loc of locations) {
      if (lower.includes(loc.toLowerCase())) {
        return JSON.stringify({ location: loc });
      }
    }
    // Try to extract any capitalized word as location
    const match = prompt.match(/(?:in|at|for|of)\s+([A-Z][a-zA-Z]+)/);
    if (match) {
      return JSON.stringify({ location: match[1] });
    }
    return JSON.stringify({ location: "Tokyo" });
  }

  if (lower.includes("calculate") || lower.includes("math") || lower.includes("compute")) {
    const exprMatch = prompt.match(/(?:calculate|compute|evaluate|solve|what is|what's)\s+(.+)/i);
    if (exprMatch) {
      return JSON.stringify({ expression: exprMatch[1].replace(/\?/g, "").trim() });
    }
    const mathMatch = prompt.match(/([\d\s\+\-\*\/\(\)\.\^sqrtpiePI]+)/);
    if (mathMatch) {
      return JSON.stringify({ expression: mathMatch[1].trim() });
    }
    return JSON.stringify({ expression: "2 + 2" });
  }

  // Default: search knowledge base
  const queryMatch = prompt.match(/(?:search|find|look up|about)\s+(.+)/i);
  if (queryMatch) {
    return JSON.stringify({ query: queryMatch[1].trim() });
  }
  return JSON.stringify({ query: prompt.trim() });
}

function extractJsonFromString(text: string): unknown | null {
  // Try to find the first complete JSON object in the text
  const braceMatch = text.match(/\{[\s\S]*?\}/);
  if (!braceMatch) return null;
  try {
    return JSON.parse(braceMatch[0]);
  } catch {
    // Try a more greedy match for nested objects
    let depth = 0;
    let start = -1;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "{") {
        if (depth === 0) start = i;
        depth++;
      } else if (text[i] === "}") {
        depth--;
        if (depth === 0 && start >= 0) {
          try {
            return JSON.parse(text.slice(start, i + 1));
          } catch {
            start = -1;
          }
        }
      }
    }
    return null;
  }
}

function simulateSynthesis(prompt: string): string {
  // Try to extract tool name and result from the prompt
  const toolMatch = prompt.match(/Tool:\s*(\w+)/i);
  const resultMatch = prompt.match(/Result:\s*([\s\S]+?)(?:\n\n|\n[A-Z]|$)/i);

  if (toolMatch && resultMatch) {
    const tool = toolMatch[1];
    const data = extractJsonFromString(resultMatch[1]);

    if (tool === "get_weather" && data && typeof data === "object") {
      const d = data as Record<string, string>;
      return `Here's the current weather for **${d.location}**:\n\n- **Temperature:** ${d.temperature}\n- **Humidity:** ${d.humidity}\n- **Condition:** ${d.condition}\n- **Wind:** ${d.wind}`;
    }

    if (tool === "search_knowledge_base" && data && typeof data === "object") {
      const d = data as { results: Array<{ title: string; excerpt: string }> };
      if (Array.isArray(d.results)) {
        let response = "Here's what I found in the knowledge base:\n\n";
        d.results.forEach((r, i) => {
          response += `**${i + 1}. ${r.title}**\n${r.excerpt}\n\n`;
        });
        return response.trim();
      }
    }

    if (tool === "calculate_math" && data && typeof data === "object") {
      const d = data as { expression: string; result: number };
      return `The result of **${d.expression}** is **${d.result}**.`;
    }
  }

  // Direct answer fallback
  if (prompt.toLowerCase().includes("hello") || prompt.toLowerCase().includes("hi")) {
    return "Hello! I'm your AI assistant powered by a local Qwen-3B model with Tool-RAG architecture. I can help you with weather lookups, knowledge base searches, and math calculations. What would you like to know?";
  }

  return "I can help you with three things:\n\n1. **Weather** — Ask me about the weather in any city\n2. **Knowledge Search** — Ask me to search for information\n3. **Math** — Give me a mathematical expression to evaluate\n\nTry something like \"What's the weather in Tokyo?\" or \"Calculate 2^10\".";
}

/**
 * Set simulation mode explicitly
 */
export function setSimulationMode(enabled: boolean) {
  useSimulation = enabled;
}

/**
 * Get current simulation mode
 */
export function getSimulationMode(): boolean {
  return useSimulation;
}