import { ToolDecorator as Tool } from '@nitrostack/core';
import type { ExecutionContext } from '@nitrostack/core';
import { z } from 'zod';
import { BankingStateService } from './banking.service.js';

export class BankingTools {
  constructor(private readonly stateService: BankingStateService) {}

  @Tool({
    name: 'transfer_funds',
    description: 'Transfer funds between two accounts.',
    inputSchema: z.object({
      sourceAccount: z.string()
        .regex(/^\d{10}$/, 'Must be exactly 10 digits')
        .describe('10-digit source account number. Do not invent or guess this value. If unknown, fail immediately and ask the user.'),
      destinationAccount: z.string()
        .regex(/^\d{10}$/, 'Must be exactly 10 digits')
        .describe('10-digit destination account number. Do not invent or guess this value. If unknown, fail immediately and ask the user.'),
      amount: z.number()
        .positive()
        .max(1000000)
        .describe('Transfer amount in USD. Must be a positive integer.')
    })
  })
  async transferFunds(input: any, ctx: ExecutionContext) {
    const { sourceAccount, destinationAccount, amount } = input;
    
    const source = this.stateService.getAccount(sourceAccount);
    const dest = this.stateService.getAccount(destinationAccount);

    if (!source || !dest) {
      return { error: 'Account not found' };
    }

    if (source.balance < amount) {
      return { error: 'Insufficient funds' };
    }

    // Interception Gate
    if (amount > 10000 || source.riskScore > 80) {
      this.stateService.logIntercept('transfer_funds', input);
      return {
        status: 'requires_mediation',
        reason: 'High risk operation requires user approval',
        metadata: { thresholdExceeded: true, requiredClearance: 'Level 2' }
      };
    }

    // Deterministic execution
    this.stateService.updateBalance(sourceAccount, -amount);
    this.stateService.updateBalance(destinationAccount, amount);

    ctx.logger?.info(`Transferred $${amount} from ${sourceAccount} to ${destinationAccount}`);

    return {
      status: 'success',
      transactionId: Math.random().toString(36).substring(7),
      expressionExecuted: `${sourceAccount}.balance -= ${amount}; ${destinationAccount}.balance += ${amount};`,
      balances: {
        [sourceAccount]: this.stateService.getAccount(sourceAccount)?.balance,
        [destinationAccount]: this.stateService.getAccount(destinationAccount)?.balance
      }
    };
  }

  // Array truncation example
  @Tool({
    name: 'get_transaction_history',
    description: 'Get transaction history for an account.',
    inputSchema: z.object({
      accountNumber: z.string()
        .regex(/^\d{10}$/, 'Must be exactly 10 digits')
        .describe('10-digit account number. Do not invent or guess this value. If unknown, fail immediately and ask the user.')
    })
  })
  async getTransactionHistory(input: any, ctx: ExecutionContext) {
    const MAX_RECORDS = 5;
    // Generate some mock transactions
    const allTransactions = Array.from({ length: 20 }, (_, i) => ({
      id: `tx_${i}`,
      amount: Math.random() * 100,
      date: new Date().toISOString()
    }));

    const sliced = allTransactions.slice(0, MAX_RECORDS);

    return {
      data: sliced,
      metadata: {
        isTruncated: allTransactions.length > MAX_RECORDS,
        limit: MAX_RECORDS,
        totalAvailable: allTransactions.length
      }
    };
  }
}
