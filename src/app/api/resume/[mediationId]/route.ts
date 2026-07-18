/**
 * GET /api/resume/[mediationId]
 *
 * Edge-native stream rehydration endpoint.
 * After the user approves/denies via POST /api/mediate, the client opens
 * a new SSE connection to this route. It:
 *   1. Polls the PendingMediation DB row until a decision appears (or it expires)
 *   2. Rehydrates the pipeline with the conversation context + decision
 *   3. Streams the remaining tokens (synthesis step) back to the client
 *
 * Because the decision is stored in the database (not in-process memory),
 * this endpoint is safe under multi-replica and scale-to-zero deployments —
 * any replica can serve the resume request regardless of which one handled /api/chat.
 */

import { getMediationEntry, deleteMediationEntry } from "@/domain/security/mediation";
import { prisma } from "@/domain/infrastructure/db";
import { chatStream } from "@/domain/agent/ollama";
import { SYNTH_SYS } from "@/domain/agent/prompts";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ mediationId: string }> }
) {
  const { mediationId } = await params;

  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      const enqueue = (event: string, data: unknown) => {
        controller.enqueue(
          enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      try {
        // Poll the database for the human's decision.
        // Poll interval: 1 second. Max wait: 10 minutes (600 iterations).
        // The entry's own expiresAt TTL enforces the outer timeout.
        let decision: { action: string; answer?: string } | null = null;
        let rawPayload: unknown = null;
        let context: Record<string, unknown> = {};
        let payloadHash = "";

        for (let i = 0; i < 600; i++) {
          const entry = await getMediationEntry(mediationId);

          if (!entry) {
            // Expired or never existed
            enqueue("error", { error: "Mediation expired or not found." });
            controller.close();
            return;
          }

          if (entry.decision) {
            decision     = entry.decision;
            rawPayload   = entry.rawPayload;
            context      = entry.context as Record<string, unknown>;
            payloadHash  = entry.payloadHash;
            break;
          }

          await new Promise(r => setTimeout(r, 1000));
        }

        if (!decision) {
          enqueue("error", { error: "Mediation timed out waiting for human decision." });
          controller.close();
          return;
        }

        // Remove the pending row — we have the decision, no longer needed
        await deleteMediationEntry(mediationId);

        enqueue("resuming", { action: decision.action, mediationId });

        const rawPayloadRecord = rawPayload as Record<string, unknown>;

        if (decision.action === 'deny') {
          await writeAuditLog(mediationId, payloadHash, 'deny', rawPayloadRecord, decision.answer);

          enqueue("token", { content: "The operation has been denied and the pipeline has been halted per your instruction." });
          enqueue("done", {
            response: "Operation denied by human oversight.",
            toolUsed: rawPayloadRecord.toolName as string ?? null,
            toolArgs: null,
            toolResult: { status: 'denied_by_human' },
            debugLog: [],
          });
          controller.close();
          return;
        }

        // APPROVED — write audit log then run synthesis
        await writeAuditLog(mediationId, payloadHash, 'approve', rawPayloadRecord, decision.answer);

        const baseUrl    = (context.baseUrl as string)  ?? process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";
        const model      = (context.model as string)    ?? "llama3.2:3b";
        const userMessage = (context.messages as Array<{ content: string }>)?.[0]?.content ?? "the operation";

        const synthPrompt = `The user approved the following high-risk banking operation after human review:

Operation Details: ${JSON.stringify(rawPayload, null, 2)}
Human Decision: APPROVED
${decision.answer ? `Human Note: ${decision.answer}` : ''}

Summarize what was authorized and confirmed. Be concise and professional.`;

        let fullResponse = "";
        for await (const tok of chatStream(baseUrl, model, SYNTH_SYS, synthPrompt, { numPredict: 256 })) {
          fullResponse += tok;
          enqueue("token", { content: tok });
        }

        enqueue("done", {
          response: fullResponse,
          toolUsed: rawPayloadRecord.toolName as string ?? "banking_operation",
          toolArgs: rawPayload,
          toolResult: { status: 'approved_by_human', mediationId },
          debugLog: [],
        });

      } catch (err) {
        const msg = err instanceof Error ? err.message : "Resume error";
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

async function writeAuditLog(
  mediationId: string,
  payloadHash: string,
  action: string,
  rawPayload: Record<string, unknown>,
  answer?: string
) {
  try {
    const amountUsd = typeof rawPayload.amount === 'number'
      ? rawPayload.amount
      : typeof rawPayload.newLimit === 'number'
        ? rawPayload.newLimit
        : null;

    const riskScore = typeof rawPayload.riskScore === 'number'
      ? rawPayload.riskScore
      : null;

    await prisma.mediationLog.create({
      data: {
        mediationId,
        toolName: (rawPayload.toolName as string) ?? 'banking_operation',
        payloadHash,
        action,
        answer: answer ?? null,
        amountUsd,
        riskScore,
      },
    });
    console.log(`[AUDIT] Immutable log written for ${mediationId} — action: ${action}`);
  } catch (err) {
    console.error("[AUDIT] Failed to write mediation log:", err);
  }
}
