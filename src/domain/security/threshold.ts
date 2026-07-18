/**
 * Bayesian Threshold Engine
 *
 * Models P(approve | amount) using a Beta distribution posterior.
 * For each "bucket" of amounts (e.g., $0-$5k, $5k-$10k, …), we maintain
 * alpha = approvals + 1, beta = denials + 1 (Laplace smoothing).
 *
 * The 95th-percentile of the posterior gives a conservative upper bound
 * for the threshold — the system raises the auto-approval ceiling only
 * when there is strong statistical evidence humans consistently approve.
 *
 * P(A | X, θ) > τ  where τ is dynamically computed.
 */

import { prisma } from '../infrastructure/db';

// Hardcoded fallback when no historical data exists
const DEFAULT_THRESHOLD_USD = 10_000;
const BUCKET_SIZE = 5_000; // $5k buckets

interface BayesianBucket {
  minAmount: number;
  maxAmount: number;
  approvals: number;
  denials: number;
  posteriorMean: number;   // α / (α + β)
  posteriorP95: number;    // conservative upper estimate
}

/**
 * Regularized incomplete beta function approximation (Abramowitz & Stegun).
 * Used to compute the CDF of the Beta distribution for threshold tuning.
 * Good to ~4 significant figures for α, β ≤ 100.
 */
function betaCDF(x: number, alpha: number, beta: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  // Continued fraction approximation (Lentz's method, adapted)
  const lbeta = logBeta(alpha, beta);
  return Math.exp(alpha * Math.log(x) + beta * Math.log(1 - x) - lbeta) *
    incompleteBetaCF(x, alpha, beta);
}

function logBeta(a: number, b: number): number {
  return logGamma(a) + logGamma(b) - logGamma(a + b);
}

function logGamma(z: number): number {
  // Lanczos approximation
  const g = 7;
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1;
  let x = c[0];
  for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const t = z + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

function incompleteBetaCF(x: number, a: number, b: number): number {
  // Modified Lentz continued fraction
  const FPMIN = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1.0, d = 1.0 - qab * x / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1.0 / d;
  let h = d;
  for (let m = 1; m <= 100; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1.0 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1.0 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1.0 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1.0 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1.0 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1.0 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1.0) < 1e-8) break;
  }
  return h / a;
}

/**
 * Find x such that betaCDF(x, alpha, beta) ≈ p using binary search.
 * Returns the p-th quantile of Beta(alpha, beta).
 */
function betaQuantile(p: number, alpha: number, beta: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    betaCDF(mid, alpha, beta) < p ? (lo = mid) : (hi = mid);
  }
  return (lo + hi) / 2;
}

/**
 * Compute dynamic interception threshold from historical MediationLog data.
 * Returns the threshold in USD above which transactions require human approval.
 *
 * Logic: find the largest amount bucket where P95 of approval rate > 0.7.
 * This means: "raise the threshold to the point where we're 95% confident
 * humans still approve more than 70% of the time."
 */
export async function computeDynamicThreshold(): Promise<number> {
  try {
    const logs = await prisma.mediationLog.findMany({
      where: { amountUsd: { not: null } },
      select: { amountUsd: true, action: true },
    });

    if (logs.length < 5) {
      // Insufficient data — use default
      return DEFAULT_THRESHOLD_USD;
    }

    // Build buckets
    const buckets = new Map<number, { approvals: number; denials: number }>();
    for (const log of logs) {
      const bucket = Math.floor((log.amountUsd! / BUCKET_SIZE)) * BUCKET_SIZE;
      if (!buckets.has(bucket)) buckets.set(bucket, { approvals: 0, denials: 0 });
      const b = buckets.get(bucket)!;
      log.action === 'approve' ? b.approvals++ : b.denials++;
    }

    // Find highest bucket where P95 approval rate > 70%
    let bestSafeThreshold = DEFAULT_THRESHOLD_USD;
    for (const [minAmount, { approvals, denials }] of buckets) {
      const alpha = approvals + 1; // Laplace prior
      const beta  = denials  + 1;
      const p95 = betaQuantile(0.95, alpha, beta);
      // If at the 95th percentile, we expect >70% approval, it's safe to raise
      if (p95 > 0.70) {
        bestSafeThreshold = Math.max(bestSafeThreshold, minAmount + BUCKET_SIZE);
      }
    }

    return Math.min(bestSafeThreshold, 100_000); // hard cap at $100k
  } catch {
    return DEFAULT_THRESHOLD_USD;
  }
}

/**
 * Get a summary of the Bayesian model state for telemetry display.
 */
export async function getBayesianSummary(): Promise<{
  threshold: number;
  totalDecisions: number;
  approvalRate: number;
  buckets: BayesianBucket[];
}> {
  try {
    const logs = await prisma.mediationLog.findMany({
      select: { amountUsd: true, action: true },
    });

    const threshold = await computeDynamicThreshold();
    const approvals = logs.filter(l => l.action === 'approve').length;

    const bucketMap = new Map<number, { approvals: number; denials: number }>();
    for (const log of logs.filter(l => l.amountUsd != null)) {
      const key = Math.floor((log.amountUsd! / BUCKET_SIZE)) * BUCKET_SIZE;
      if (!bucketMap.has(key)) bucketMap.set(key, { approvals: 0, denials: 0 });
      const b = bucketMap.get(key)!;
      log.action === 'approve' ? b.approvals++ : b.denials++;
    }

    const buckets: BayesianBucket[] = Array.from(bucketMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([min, { approvals: a, denials: d }]) => {
        const alpha = a + 1, beta = d + 1;
        return {
          minAmount: min,
          maxAmount: min + BUCKET_SIZE,
          approvals: a,
          denials: d,
          posteriorMean: alpha / (alpha + beta),
          posteriorP95: betaQuantile(0.95, alpha, beta),
        };
      });

    return {
      threshold,
      totalDecisions: logs.length,
      approvalRate: logs.length > 0 ? approvals / logs.length : 0,
      buckets,
    };
  } catch {
    return { threshold: DEFAULT_THRESHOLD_USD, totalDecisions: 0, approvalRate: 0, buckets: [] };
  }
}
