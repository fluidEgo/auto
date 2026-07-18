/**
 * GET /api/telemetry
 *
 * Returns live Bayesian threshold model state for the telemetry panel.
 * Reads MediationLog history and computes P(approve | amount) posterior.
 */

import { getBayesianSummary } from "@/domain/security/threshold";

export const runtime = "nodejs";

export async function GET() {
  try {
    const summary = await getBayesianSummary();
    return Response.json(summary);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    return Response.json({ error: msg }, { status: 500 });
  }
}
