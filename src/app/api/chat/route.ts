/**
 * Chat API — SSE streaming endpoint
 *
 * POST { baseUrl, model, message } → streams debug + token + done events
 *
 * On mediation suspend:
 *   1. Emits `suspension_active` event with mediationId + payloadHash
 *   2. Closes the SSE stream immediately (no hanging connection)
 *   3. Stores the conversation context in the mediation entry
 *   4. Client reconnects via GET /api/resume/[mediationId] after POST /api/mediate
 *
 * Pipeline automatically selects:
 *   1. Native ReAct loop via /v1/chat/completions (tool-calling models)
 *   2. Legacy 4-step fallback (non-tool-calling models)
 */

import { runPipeline } from "@/domain/agent/pipeline";
import { randomUUID } from "crypto";
import { createMediationEntry } from "@/domain/security/mediation";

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

      const enqueue = (event: string, data: unknown) => {
        controller.enqueue(
          enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      try {
        const generator = runPipeline(baseUrl, model, message);
        let next = await generator.next();

        while (!next.done) {
          const event = next.value;

          if (event.type === "debug" && event.debug) {
            enqueue("debug", event.debug);
          } else if (event.type === "token" && event.token) {
            fullResponse += event.token;
            enqueue("token", { content: event.token });
          } else if (event.type === "done" && event.result) {
            enqueue("done", {
              response: fullResponse || event.result.response,
              toolUsed: event.result.toolUsed,
              toolArgs: event.result.toolArgs,
              toolResult: event.result.toolResult,
              debugLog: event.result.debugLog,
              error: event.result.error,
            });
          } else if (event.type === "suspend") {
            const mediationId = randomUUID();
            const suspendPayload = event.suspendPayload as Record<string, unknown>;

            // Store rehydration context alongside the mediation entry.
            // The resume endpoint will use this to replay the pipeline
            // from the suspension point with the human's decision injected.
            const payloadHash = await createMediationEntry(
              mediationId,
              suspendPayload,
              {
                baseUrl,
                model,
                messages: [{ role: "user", content: message }],
              }
            );

            // Emit suspension_active and CLOSE the connection immediately.
            // This frees the server compute — the client will reconnect via
            // GET /api/resume/[mediationId] after the user makes a decision.
            enqueue("suspension_active", {
              ...suspendPayload,
              mediationId,
              payloadHash,
              resumeUrl: `/api/resume/${mediationId}`,
            });

            controller.close();
            return; // Exit the generator loop; stream is closed
          }

          next = await generator.next();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Pipeline error";
        enqueue("error", { error: msg });
      } finally {
        try { controller.close(); } catch { /* already closed */ }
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