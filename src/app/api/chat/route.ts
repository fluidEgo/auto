/**
 * Chat API — SSE streaming endpoint
 *
 * POST { baseUrl, model, message, mode? } → streams debug + token + done events
 *
 * mode: "single" (default) — existing 4-step pipeline (Route → Extract → Execute → Synthesize)
 * mode: "plan"             — multi-agent Plan-and-Execute (Plan → Sequential Execute → Synthesize)
 */

import { runPipeline } from "@/lib/pipeline";
import { runMultiAgentPipeline } from "@/lib/multi-agent-provider";

export const runtime = "nodejs";
export const maxDuration = 120; // 2 min for multi-step plans

export async function POST(request: Request) {
  let baseUrl: string;
  let model: string;
  let message: string;
  let mode: string;

  try {
    const body = await request.json();
    baseUrl = body.baseUrl;
    model = body.model;
    message = body.message;
    mode = body.mode || "single";

    if (!baseUrl || typeof baseUrl !== "string") {
      return Response.json({ error: "baseUrl is required" }, { status: 400 });
    }
    if (!model || typeof model !== "string") {
      return Response.json({ error: "model is required" }, { status: 400 });
    }
    if (!message || typeof message !== "string") {
      return Response.json({ error: "message is required" }, { status: 400 });
    }
    if (mode !== "single" && mode !== "plan") {
      return Response.json(
        { error: 'mode must be "single" or "plan"' },
        { status: 400 }
      );
    }

    // Basic URL validation — only allow http:// or https://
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
        if (mode === "plan") {
          // Multi-agent Plan-and-Execute pipeline
          for await (const event of runMultiAgentPipeline(
            baseUrl,
            model,
            message
          )) {
            if (event.type === "debug" && event.debug) {
              controller.enqueue(
                enc.encode(
                  `event: debug\ndata: ${JSON.stringify(event.debug)}\n\n`
                )
              );
            } else if (event.type === "plan" && event.plan) {
              controller.enqueue(
                enc.encode(
                  `event: plan\ndata: ${JSON.stringify(event.plan)}\n\n`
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
                    plan: event.result.plan,
                    steps: event.result.steps,
                    error: event.result.error,
                  })}\n\n`
                )
              );
            }
          }
        } else {
          // Single-tool pipeline (original behavior)
          for await (const event of runPipeline(
            baseUrl,
            model,
            message
          )) {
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