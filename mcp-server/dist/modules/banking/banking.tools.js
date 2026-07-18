var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { ToolDecorator as Tool } from '@nitrostack/core';
import { TransferFundsSchema, UpdateCreditLimitSchema, GetTransactionHistorySchema, CheckLoanEligibilitySchema } from './banking.schemas.js';
export class BankingTools {
    stateService;
    constructor(stateService) {
        this.stateService = stateService;
        this.transferFunds = this.transferFunds.bind(this);
        this.updateCreditLimit = this.updateCreditLimit.bind(this);
        this.getTransactionHistory = this.getTransactionHistory.bind(this);
        this.checkLoanEligibility = this.checkLoanEligibility.bind(this);
    }
    async transferFunds(input, ctx) {
        const { sourceAccount, destinationAccount, amount } = input;
        if (!sourceAccount || !/^\d{10}$/.test(sourceAccount)) {
            return { error: 'Validation failed: Source account number must be exactly 10 digits. Do not guess or pad the number. Ask the user for the exact number.' };
        }
        if (!destinationAccount || !/^\d{10}$/.test(destinationAccount)) {
            return { error: 'Validation failed: Destination account number must be exactly 10 digits. Do not guess or pad the number. Ask the user for the exact number.' };
        }
        if (typeof amount !== 'number' || amount <= 0 || amount > 1000000) {
            return { error: 'Validation failed: Transfer amount must be a positive number up to 1,000,000. Ask the user to specify a valid amount.' };
        }
        const source = await this.stateService.getAccount(sourceAccount);
        const dest = await this.stateService.getAccount(destinationAccount);
        if (!source || !dest) {
            return { error: 'Account not found' };
        }
        if (source.balance < amount) {
            return { error: 'Insufficient funds' };
        }
        // Interception Gate
        if (amount > 10000 || source.riskScore > 80) {
            await this.stateService.logIntercept('transfer_funds', input, 'requires_mediation');
            return {
                status: 'requires_mediation',
                reason: 'High risk operation requires user approval',
                metadata: { thresholdExceeded: true, requiredClearance: 'Level 2' }
            };
        }
        // Deterministic execution
        await this.stateService.updateBalance(sourceAccount, -amount);
        await this.stateService.updateBalance(destinationAccount, amount);
        ctx.logger?.info(`Transferred $${amount} from ${sourceAccount} to ${destinationAccount}`);
        const newSource = await this.stateService.getAccount(sourceAccount);
        const newDest = await this.stateService.getAccount(destinationAccount);
        return {
            status: 'success',
            transactionId: Math.random().toString(36).substring(7),
            expressionExecuted: `${sourceAccount}.balance -= ${amount}; ${destinationAccount}.balance += ${amount};`,
            balances: {
                [sourceAccount]: newSource?.balance,
                [destinationAccount]: newDest?.balance
            }
        };
    }
    // Array truncation example
    async updateCreditLimit(input, ctx) {
        const { accountNumber, newLimit } = input;
        if (!accountNumber || !/^\d{10}$/.test(accountNumber)) {
            return { error: 'Validation failed: Account number must be exactly 10 digits. Do not guess or pad the number. Ask the user for the exact number.' };
        }
        if (typeof newLimit !== 'number' || newLimit <= 0 || newLimit > 100000) {
            return { error: 'Validation failed: New limit must be a positive number up to 100,000. Ask the user for a valid limit.' };
        }
        const account = await this.stateService.getAccount(accountNumber);
        if (!account) {
            return { error: 'Account not found' };
        }
        // Interception Gate for high risk accounts or large limits
        if (newLimit > 50000 || account.riskScore > 80) {
            await this.stateService.logIntercept('update_credit_limit', input, 'requires_mediation');
            return {
                status: 'requires_mediation',
                reason: 'High risk credit limit update requires user approval',
                metadata: { thresholdExceeded: true, requiredClearance: 'Level 2' }
            };
        }
        // Log this non-mediated update to the audit trail
        await this.stateService.logIntercept('update_credit_limit', input, 'success');
        ctx.logger?.info(`Updated credit limit for ${accountNumber} to $${newLimit}`);
        const newAccount = await this.stateService.getAccount(accountNumber);
        return {
            status: 'success',
            transactionId: Math.random().toString(36).substring(7),
            expressionExecuted: `${accountNumber}.creditLimit = ${newLimit};`,
            balances: {
                [accountNumber]: newAccount?.balance,
                newCreditLimit: newLimit
            }
        };
    }
    async getTransactionHistory(input, ctx) {
        const { accountNumber } = input;
        if (!accountNumber || !/^\d{10}$/.test(accountNumber)) {
            return { error: 'Validation failed: Account number must be exactly 10 digits. Do not guess or pad the number. Ask the user for the exact number.' };
        }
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
    async checkLoanEligibility(input, ctx) {
        const { accountNumber, loanAmount } = input;
        if (!accountNumber || !/^\d{10}$/.test(accountNumber)) {
            return { error: 'Validation failed: Account number must be exactly 10 digits. Do not guess or pad the number. Ask the user for the exact number.' };
        }
        if (typeof loanAmount !== 'number' || loanAmount <= 0) {
            return { error: 'Validation failed: Loan amount must be a positive number. Ask the user for a valid amount.' };
        }
        const account = await this.stateService.getAccount(accountNumber);
        if (!account) {
            return { error: 'Account not found' };
        }
        const maxEligible = account.balance * 5;
        const isEligible = loanAmount <= maxEligible && account.riskScore < 50;
        await this.stateService.logIntercept('check_loan_eligibility', input, isEligible ? 'eligible' : 'ineligible');
        ctx.logger?.info(`Checked loan eligibility for ${accountNumber}, eligible: ${isEligible}`);
        return {
            status: 'success',
            accountNumber,
            requestedAmount: loanAmount,
            isEligible,
            reason: isEligible
                ? 'Account meets all criteria.'
                : (account.riskScore >= 50 ? 'Risk score too high.' : 'Requested amount exceeds maximum eligible amount.'),
            maxEligibleAmount: maxEligible
        };
    }
}
__decorate([
    Tool({
        name: 'transfer_funds',
        description: 'Transfer funds between two accounts.',
        inputSchema: TransferFundsSchema
    }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], BankingTools.prototype, "transferFunds", null);
__decorate([
    Tool({
        name: 'update_credit_limit',
        description: 'Update the credit limit for an account.',
        inputSchema: UpdateCreditLimitSchema
    }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], BankingTools.prototype, "updateCreditLimit", null);
__decorate([
    Tool({
        name: 'get_transaction_history',
        description: 'Get transaction history for an account.',
        inputSchema: GetTransactionHistorySchema
    }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], BankingTools.prototype, "getTransactionHistory", null);
__decorate([
    Tool({
        name: 'check_loan_eligibility',
        description: 'Check if an account is eligible for a loan.',
        inputSchema: CheckLoanEligibilitySchema
    }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], BankingTools.prototype, "checkLoanEligibility", null);
