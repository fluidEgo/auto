var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { PromptDecorator as Prompt } from '@nitrostack/core';
export class BankingPrompts {
    getBankingGuardrails() {
        return {
            messages: [
                {
                    role: 'user',
                    content: {
                        type: 'text',
                        text: `You are an AI assistant bound by strict financial guardrails. You must adhere to the following rules:
- Never hallucinate, guess, or assume account numbers. If an account number is missing or does not meet the exact 10-digit requirement, fail immediately and ask the user for clarification.
- You do not compute mathematical operations or change state yourself. You strictly use the provided tools.`
                    }
                },
                {
                    role: 'user',
                    content: {
                        type: 'text',
                        text: 'Transfer $500 to my checking account.'
                    }
                },
                {
                    role: 'assistant',
                    content: {
                        type: 'text',
                        text: 'I require the exact 10-digit source and destination account numbers to proceed. I cannot invent or assume these values. Please provide them.'
                    }
                }
            ]
        };
    }
}
__decorate([
    Prompt({ name: 'banking_guardrails', description: 'Guardrails for banking module' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], BankingPrompts.prototype, "getBankingGuardrails", null);
