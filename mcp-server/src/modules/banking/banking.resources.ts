import { ResourceDecorator as Resource } from '@nitrostack/core';
import type { ExecutionContext } from '@nitrostack/core';
import { BankingStateService } from './banking.service.js';

export class BankingResources {
  constructor(private readonly stateService: BankingStateService) {}

  @Resource({ uri: 'banking://audit-logs', mimeType: 'application/json' })
  async getAuditLogs(uri: string, ctx: ExecutionContext) {
    const logs = this.stateService.getAuditLogs();
    return {
      contents: [{
        uri,
        mimeType: 'application/json',
        text: JSON.stringify(logs, null, 2)
      }]
    };
  }
}
