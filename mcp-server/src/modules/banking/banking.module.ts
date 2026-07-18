import { Module } from '@nitrostack/core';
import { BankingTools } from './banking.tools.js';
import { BankingResources } from './banking.resources.js';
import { BankingPrompts } from './banking.prompts.js';
import { BankingStateService } from './banking.service.js';

@Module({
  name: 'banking',
  description: 'Zero-trust gateway for enterprise financial operations',
  controllers: [BankingTools, BankingResources, BankingPrompts],
  providers: [BankingStateService]
})
export class BankingModule {}
