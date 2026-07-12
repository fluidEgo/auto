/**
 * Models API — Proxy to Ollama /api/tags
 *
 * GET ?baseUrl=http://localhost:11434 → { models: [...] }
 */

import { listModels, checkHealth } from "@/lib/ollama";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const baseUrl = searchParams.get("baseUrl") || "http://localhost:11434";

  // Validate URL
  if (!/^https?:\/\/.+/.test(baseUrl)) {
    return Response.json(
      { error: "baseUrl must start with http:// or https://" },
      { status: 400 }
    );
  }

  try {
    const [healthy, models] = await Promise.all([
      checkHealth(baseUrl),
      listModels(baseUrl),
    ]);

    return Response.json({
      ok: true,
      healthy,
      models: models.map((m) => ({
        name: m.name,
        size: m.size ? `${(m.size / 1e9).toFixed(1)}B` : undefined,
      })),
      toolNames: ["get_weather", "search_knowledge_base", "calculate_math"],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to reach Ollama";
    return Response.json(
      { ok: false, healthy: false, error: msg, models: [], toolNames: [] },
      { status: 502 }
    );
  }
}