import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const DEFAULT_THRESHOLD_USD = 10000;
const BUCKET_SIZE = 5000;

function logGamma(z: number): number {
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

function betaCDF(x: number, alpha: number, beta: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const lbeta = logGamma(alpha) + logGamma(beta) - logGamma(alpha + beta);
  return Math.exp(alpha * Math.log(x) + beta * Math.log(1 - x) - lbeta) * incompleteBetaCF(x, alpha, beta);
}

function betaQuantile(p: number, alpha: number, beta: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    betaCDF(mid, alpha, beta) < p ? (lo = mid) : (hi = mid);
  }
  return (lo + hi) / 2;
}

export class BankingStateService {
  async getAccount(id: string) {
    return prisma.account.findUnique({ where: { id } });
  }

  async updateBalance(id: string, amount: number) {
    return prisma.account.update({
      where: { id },
      data: { balance: { increment: amount } }
    });
  }

  async updateRiskScore(id: string, newScore: number) {
    return prisma.account.update({
      where: { id },
      data: { riskScore: newScore }
    });
  }

  async logIntercept(operation: string, payload: any, result: string, idempotencyKey?: string) {
    return prisma.auditLog.create({
      data: {
        toolName: operation,
        payload: JSON.stringify(payload),
        result,
        idempotencyKey
      }
    });
  }

  async getAuditLogs() {
    return prisma.auditLog.findMany({
      orderBy: { timestamp: 'desc' },
      take: 50
    });
  }

  async getDynamicThreshold(): Promise<number> {
    try {
      const logs = await prisma.mediationLog.findMany({
        where: { amountUsd: { not: null } },
        select: { amountUsd: true, action: true },
      });

      if (logs.length < 5) {
        return DEFAULT_THRESHOLD_USD;
      }

      const buckets = new Map<number, { approvals: number; denials: number }>();
      for (const log of logs) {
        const bucket = Math.floor((log.amountUsd! / BUCKET_SIZE)) * BUCKET_SIZE;
        if (!buckets.has(bucket)) buckets.set(bucket, { approvals: 0, denials: 0 });
        const b = buckets.get(bucket)!;
        log.action === 'approve' ? b.approvals++ : b.denials++;
      }

      let bestSafeThreshold = DEFAULT_THRESHOLD_USD;
      for (const [minAmount, { approvals, denials }] of buckets) {
        const alpha = approvals + 1;
        const beta  = denials  + 1;
        const p95 = betaQuantile(0.95, alpha, beta);
        if (p95 > 0.70) {
          bestSafeThreshold = Math.max(bestSafeThreshold, minAmount + BUCKET_SIZE);
        }
      }

      return Math.min(bestSafeThreshold, 100_000);
    } catch (err) {
      console.error('Failed to compute dynamic threshold:', err);
      return DEFAULT_THRESHOLD_USD;
    }
  }
}
