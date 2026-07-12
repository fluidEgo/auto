/**
 * Chat API Route — SSE Streaming Endpoint
 *
 * Accepts POST requests with { message: string, model?: string } and streams back
 * pipeline steps and synthesis tokens via Server-Sent Events.
 *
 * Event types:
 *   step   — Pipeline stage update (routing, extracting, executing, synthesizing)
 *   token  — Partial text token from synthesis
 *   done   — Final result with all metadata
 *   error  — Fatal error
 */

import { runPipelineStreaming } from "@/lib/agent-pipeline";
import { checkOllamaAvailable, getSimulationMode, listModels } from "@/lib/llm-client";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const message = body.message;
    const model = body.model; // Optional runtime model override

    if (!message || typeof message !== "string") {
      return new Response(JSON.stringify({ error: "Message is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        let fullResponse = "";

        try {
          for await (const event of runPipelineStreaming(message, model)) {
            if (event.type === "step") {
              const data = `event: step\ndata: ${JSON.stringify(event.step)}\n\n`;
              controller.enqueue(encoder.encode(data));
            } else if (event.type === "token") {
              fullResponse += event.content;
              const data = `event: token\ndata: ${JSON.stringify({ content: event.content })}\n\n`;
              controller.enqueue(encoder.encode(data));
            } else if (event.type === "done") {
              const data = `event: done\ndata: ${JSON.stringify({
                response: fullResponse || event.result.response,
                toolUsed: event.result.toolUsed,
                toolArgs: event.result.toolArgs,
                toolResult: event.result.toolResult,
                steps: event.result.steps,
                error: event.result.error,
                model: event.result.model,
              })}\n\n`;
              controller.enqueue(encoder.encode(data));
            }
          }
        } catch (err) {
          const errorMsg = err instanceof Error ? err.message : "Pipeline error";
          controller.enqueue(
            encoder.encode(
              `event: error\ndata: ${JSON.stringify({ error: errorMsg })}\n\n`
            )
          );
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: "Invalid request body" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }
}

/**
 * GET /api/chat — Returns status info including available models
 */
export async function GET() {
  const [ollamaAvailable, models] = await Promise.all([
    checkOllamaAvailable(),
    listModels(),
  ]);
  const simMode = getSimulationMode();

  return Response.json({
    status: "ok",
    ollamaAvailable,
    simulationMode: simMode,
    currentModel: process.env.OLLAMA_MODEL || "qwen2.5:3b",
    models,
    tools: ["get_weather", "search_knowledge_base", "calculate_math"],
    architecture: "Tool-RAG 4-Step Pipeline",
  });
}