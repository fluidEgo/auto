/**
 * Distributed HITL Mediation Store
 * =================================
 * Replaces the original in-process `mediationMap` with a Prisma-backed
 * `PendingMediation` table. This makes the suspension/resume flow
 * safe under:
 *   - NitroCloud scale-to-zero (instance can restart between suspend & resume)
 *   - Multi-replica deployments (resume request can hit a different pod)
 *   - Process crashes mid-flow
 *
 * The API surface is identical to the old Map-based implementation so
 * nothing else in the codebase needs to change except the import.
 */

import { createHash } from 'crypto';
import { prisma } from '../infrastructure/db';
import type { RehydrationContext } from '../interfaces/types';

// ─── Cryptographic Verification ──────────────────────────────────────────────

/**
 * Compute a deterministic SHA-256 hash of any serialisable payload.
 * Keys are sorted before serialisation to guard against insertion-order
 * differences producing different hashes for the same logical payload.
 */
export function hashPayload(payload: unknown): string {
  const canonical = JSON.stringify(payload, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort())
      : v
  );
  return createHash('sha256').update(canonical).digest('hex');
}

// ─── DB-Backed Mediation Entry ────────────────────────────────────────────────

/**
 * Persist a new mediation entry to the database.
 *
 * Returns the SHA-256 payload hash so the chat route can include it in the
 * `suspension_active` SSE event for the client to submit back at approval time.
 *
 * TTL is enforced via the `expiresAt` timestamp — stale entries are filtered
 * out on read. A cleanup cron can periodically delete expired rows.
 */
export async function createMediationEntry(
  mediationId: string,
  payload: unknown,
  context?: RehydrationContext
): Promise<string> {
  const payloadHash = hashPayload(payload);
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

  await prisma.pendingMediation.create({
    data: {
      mediationId,
      payloadHash,
      rawPayload: JSON.stringify(payload),
      contextJson: JSON.stringify(context ?? {}),
      expiresAt,
    },
  });

  console.log(`[MEDIATION] Created DB entry ${mediationId.slice(0, 8)}… expires ${expiresAt.toISOString()}`);
  return payloadHash;
}

/**
 * Record the human's decision on an existing mediation entry.
 * Called by POST /api/mediate after hash verification passes.
 */
export async function recordMediationDecision(
  mediationId: string,
  action: 'approve' | 'deny',
  answer?: string
): Promise<void> {
  await prisma.pendingMediation.update({
    where: { mediationId },
    data: {
      decision: JSON.stringify({ action, answer }),
      resolvedAt: new Date(),
    },
  });
}

/**
 * Fetch a live (non-expired) mediation entry by ID.
 * Returns null if the entry doesn't exist or has expired.
 */
export async function getMediationEntry(mediationId: string): Promise<{
  payloadHash: string;
  rawPayload: unknown;
  context: RehydrationContext;
  decision: { action: string; answer?: string } | null;
} | null> {
  const row = await prisma.pendingMediation.findUnique({
    where: { mediationId },
  });

  if (!row) return null;

  // Enforce TTL — treat expired entries as not found
  if (row.expiresAt < new Date()) {
    console.warn(`[MEDIATION] Entry ${mediationId.slice(0, 8)}… has expired, treating as not found.`);
    await prisma.pendingMediation.delete({ where: { mediationId } }).catch(() => {});
    return null;
  }

  return {
    payloadHash: row.payloadHash,
    rawPayload: JSON.parse(row.rawPayload),
    context: JSON.parse(row.contextJson) as RehydrationContext,
    decision: row.decision ? JSON.parse(row.decision) : null,
  };
}

/**
 * Delete a mediation entry after it has been fully resolved.
 * Called by GET /api/resume once the decision has been consumed.
 */
export async function deleteMediationEntry(mediationId: string): Promise<void> {
  await prisma.pendingMediation.delete({ where: { mediationId } }).catch(() => {});
}

/**
 * Cleanup: remove all expired PendingMediation rows.
 * Safe to call from a cron or on every startup.
 */
export async function purgeExpiredMediations(): Promise<number> {
  const { count } = await prisma.pendingMediation.deleteMany({
    where: { expiresAt: { lt: new Date() } },
  });
  if (count > 0) {
    console.log(`[MEDIATION] Purged ${count} expired mediation row(s).`);
  }
  return count;
}
