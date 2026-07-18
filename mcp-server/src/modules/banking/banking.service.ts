import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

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
}
