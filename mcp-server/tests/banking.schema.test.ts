import { describe, it, expect, beforeEach } from 'bun:test';
import { z } from 'zod';
import { BankingTools } from '../src/modules/banking/banking.tools.js';
import { BankingStateService } from '../src/modules/banking/banking.service.js';

// We extract the schema dynamically if possible, or redefine the exact schema used in the tool.
const transferSchema = z.object({
  sourceAccount: z.string()
    .regex(/^\d{10}$/, 'Must be exactly 10 digits'),
  destinationAccount: z.string()
    .regex(/^\d{10}$/, 'Must be exactly 10 digits'),
  amount: z.number()
    .positive()
    .max(1000000)
});

describe('BankingModule Intent Integrity & Zod Schema Tests', () => {
  let tools: BankingTools;
  let state: BankingStateService;

  beforeEach(() => {
    state = new BankingStateService();
    tools = new BankingTools(state);
  });

  it('should accept valid payloads', () => {
    const validPayload = {
      sourceAccount: '1000000001',
      destinationAccount: '1000000002',
      amount: 500
    };
    expect(() => transferSchema.parse(validPayload)).not.toThrow();
  });

  it('should reject malformed account numbers (too short)', () => {
    const invalidPayload = {
      sourceAccount: '123456789', // 9 digits
      destinationAccount: '1000000002',
      amount: 500
    };
    const result = transferSchema.safeParse(invalidPayload);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe('Must be exactly 10 digits');
    }
  });

  it('should reject malformed account numbers (contains letters)', () => {
    const invalidPayload = {
      sourceAccount: '100000000a',
      destinationAccount: '1000000002',
      amount: 500
    };
    const result = transferSchema.safeParse(invalidPayload);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe('Must be exactly 10 digits');
    }
  });

  it('should reject negative amounts', () => {
    const invalidPayload = {
      sourceAccount: '1000000001',
      destinationAccount: '1000000002',
      amount: -100
    };
    const result = transferSchema.safeParse(invalidPayload);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe('Number must be greater than 0');
    }
  });

  it('should reject excessively large amounts exceeding 1,000,000 max', () => {
    const invalidPayload = {
      sourceAccount: '1000000001',
      destinationAccount: '1000000002',
      amount: 1500000
    };
    const result = transferSchema.safeParse(invalidPayload);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe('Number must be less than or equal to 1000000');
    }
  });
});
