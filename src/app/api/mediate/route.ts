/**
 * POST /api/mediate
 *
 * Receives the human's approve/deny decision for a suspended operation.
 * - Looks up the PendingMediation row from the database (replica-safe)
 * - Verifies payloadHash (cryptographic intent verification)
 * - Persists the decision so the resume SSE endpoint can read it
 * - Returns immediately; the resume endpoint polls the DB for the decision
 */

import { getMediationEntry, recordMediationDecision } from "@/domain/security/mediation";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { mediationId, action, answer, payloadHash } = body;

    if (!mediationId) {
      return Response.json({ error: "mediationId is required" }, { status: 400 });
    }
    if (!action || !['approve', 'deny'].includes(action)) {
      return Response.json({ error: "action must be 'approve' or 'deny'" }, { status: 400 });
    }

    const entry = await getMediationEntry(mediationId);
    if (!entry) {
      return Response.json({ error: "Invalid or expired mediationId" }, { status: 404 });
    }

    // ── Cryptographic Intent Verification ────────────────────────────────────
    // Verify the hash the client submits matches what was computed at suspension
    // time. This proves the human authorised the exact payload they were shown.
    if (!payloadHash || payloadHash !== entry.payloadHash) {
      console.error(
        `[MEDIATION] Hash mismatch for ${mediationId}.\n` +
        `  Stored:   ${entry.payloadHash.slice(0, 24)}...\n` +
        `  Received: ${(payloadHash as string).slice(0, 24)}...`
      );
      return Response.json(
        { error: "Payload integrity check failed. The approved payload does not match what was presented for review." },
        { status: 403 }
      );
    }

    // ── Persist Decision to DB ───────────────────────────────────────────────
    // Writing to the database means any replica can serve the resume request.
    await recordMediationDecision(mediationId, action as 'approve' | 'deny', answer);

    console.log(`[MEDIATION] ${mediationId} decision recorded: ${action}`);

    return Response.json({
      success: true,
      action,
      mediationId,
      resumeUrl: `/api/resume/${mediationId}`,
    });
  } catch (err) {
    console.error("[MEDIATION] Error in POST /api/mediate:", err);
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
}
