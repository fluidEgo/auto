/**
 * Chat API — SSE streaming endpoint
 *
 * POST { baseUrl, model, message } → streams debug + token + done events
 *
 * Pipeline automatically selects:
 *   1. Native ReAct loop via /v1/chat/completions (tool-calling models)
 *   2. Legacy 4-step fallback (non-tool-calling models)
 */

import { runPipeline } from "@/lib/pipeline";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  let baseUrl: string;
  let model: string;
  let message: string;

  try {
    const body = await request.json();
    baseUrl = body.baseUrl;
    model = body.model;
    message = body.message;

    if (!baseUrl || typeof baseUrl !== "string") {
      return Response.json({ error: "baseUrl is required" }, { status: 400 });
    }
    if (!model || typeof model !== "string") {
      return Response.json({ error: "model is required" }, { status: 400 });
    }
    if (!message || typeof message !== "string") {
      return Response.json({ error: "message is required" }, { status: 400 });
    }

    if (!/^https?:\/\/.+/.test(baseUrl)) {
      return Response.json(
        { error: "baseUrl must start with http:// or https://" },
        { status: 400 }
      );
    }
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      let fullResponse = "";

      try {
        for await (const event of runPipeline(baseUrl, model, message)) {
          if (event.type === "debug" && event.debug) {
            controller.enqueue(
              enc.encode(
                `event: debug\ndata: ${JSON.stringify(event.debug)}\n\n`
              )
            );
          } else if (event.type === "token" && event.token) {
            fullResponse += event.token;
            controller.enqueue(
              enc.encode(
                `event: token\ndata: ${JSON.stringify({
                  content: event.token,
                })}\n\n`
              )
            );
          } else if (event.type === "done" && event.result) {
            controller.enqueue(
              enc.encode(
                `event: done\ndata: ${JSON.stringify({
                  response: fullResponse || event.result.response,
                  toolUsed: event.result.toolUsed,
                  toolArgs: event.result.toolArgs,
                  toolResult: event.result.toolResult,
                  debugLog: event.result.debugLog,
                  error: event.result.error,
                })}\n\n`
              )
            );
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Pipeline error";
        controller.enqueue(
          enc.encode(
            `event: error\ndata: ${JSON.stringify({ error: msg })}\n\n`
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
}