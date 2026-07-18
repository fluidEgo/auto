import { z } from 'zod';
export const TransferFundsSchema = z.object({
    sourceAccount: z.string().optional()
        .describe('Source account number. Do not invent, guess, or pad this value. If unknown, leave this blank.'),
    destinationAccount: z.string().optional()
        .describe('Destination account number. Do not invent, guess, or pad this value. If unknown, leave this blank.'),
    amount: z.number().optional()
        .describe('Transfer amount in USD.')
});
export const UpdateCreditLimitSchema = z.object({
    accountNumber: z.string().optional()
        .describe('Account number. Do not invent, guess, or pad this value. If unknown, leave this blank.'),
    newLimit: z.number().optional()
        .describe('The new credit limit amount in USD.')
});
export const GetTransactionHistorySchema = z.object({
    accountNumber: z.string().optional()
        .describe('Account number. Do not invent, guess, or pad this value. If unknown, leave this blank.')
});
export const CheckLoanEligibilitySchema = z.object({
    accountNumber: z.string().optional()
        .describe('Account number. Do not invent, guess, or pad this value. If unknown, leave this blank.'),
    loanAmount: z.number().optional()
        .describe('Requested loan amount in USD.')
});
