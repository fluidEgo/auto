import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
export class BankingStateService {
    async getAccount(id) {
        return prisma.account.findUnique({ where: { id } });
    }
    async updateBalance(id, amount) {
        return prisma.account.update({
            where: { id },
            data: { balance: { increment: amount } }
        });
    }
    async updateRiskScore(id, newScore) {
        return prisma.account.update({
            where: { id },
            data: { riskScore: newScore }
        });
    }
    async logIntercept(operation, payload, result, idempotencyKey) {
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
