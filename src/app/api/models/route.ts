/**
 * Models API — Proxy to Ollama /api/tags
 *
 * GET ?baseUrl=http://localhost:11434 → { models: [...] }
 */

import { listModels, checkHealth } from "@/domain/agent/ollama";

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
      toolNames: [
        "web_search",
        "fetch_url",
        "get_weather",
        "execute_code",
        "calculate_math",
        "read_file",
        "list_directory",
        "search_codebase",
        "read_file_chunk",
        "query_pdf",
        "fetch_url_markdown",
      ],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to reach Ollama";
    return Response.json(
      { ok: false, healthy: false, error: msg, models: [], toolNames: [] },
      { status: 502 }
    );
  }
}