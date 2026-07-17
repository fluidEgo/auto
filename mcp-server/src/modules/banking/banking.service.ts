export interface Account {
  id: string;
  balance: number;
  riskScore: number;
}

export interface AuditLogEntry {
  timestamp: string;
  operation: string;
  payload: any;
}

export class BankingStateService {
  private readonly ledger: Record<string, Account> = {
    '1000000001': { id: '1000000001', balance: 1000, riskScore: 10 },
    '1000000002': { id: '1000000002', balance: 5000, riskScore: 30 },
    '1000000003': { id: '1000000003', balance: 20000, riskScore: 85 },
  };

  private readonly auditLogs: AuditLogEntry[] = [];

  getAccount(id: string): Account | undefined {
    return this.ledger[id];
  }

  updateBalance(id: string, amount: number): void {
    if (this.ledger[id]) {
      this.ledger[id].balance += amount;
    }
  }

  logIntercept(operation: string, payload: any): void {
    this.auditLogs.push({
      timestamp: new Date().toISOString(),
      operation,
      payload
    });
  }

  getAuditLogs(): AuditLogEntry[] {
    return [...this.auditLogs];
  }
}
