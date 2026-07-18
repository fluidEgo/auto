import { z } from 'zod';

export const TransferFundsSchema = z.object({
  sourceAccount: z.string().regex(/^\d{10}$/, 'Must be exactly 10 digits')
    .describe('Source account number. Do not invent, guess, or pad this value. If unknown, leave this blank.'),
  destinationAccount: z.string().regex(/^\d{10}$/, 'Must be exactly 10 digits')
    .describe('Destination account number. Do not invent, guess, or pad this value. If unknown, leave this blank.'),
  amount: z.number().positive().max(1000000)
    .describe('Transfer amount in USD.')
});

export const UpdateCreditLimitSchema = z.object({
  accountNumber: z.string().regex(/^\d{10}$/, 'Must be exactly 10 digits')
    .describe('Account number. Do not invent, guess, or pad this value. If unknown, leave this blank.'),
  newLimit: z.number().positive().max(100000)
    .describe('The new credit limit amount in USD.')
});

export const GetTransactionHistorySchema = z.object({
  accountNumber: z.string().regex(/^\d{10}$/, 'Must be exactly 10 digits')
    .describe('Account number. Do not invent, guess, or pad this value. If unknown, leave this blank.')
});

export const CheckLoanEligibilitySchema = z.object({
  accountNumber: z.string().regex(/^\d{10}$/, 'Must be exactly 10 digits')
    .describe('Account number. Do not invent, guess, or pad this value. If unknown, leave this blank.'),
  loanAmount: z.number().positive()
    .describe('Requested loan amount in USD.')
});
