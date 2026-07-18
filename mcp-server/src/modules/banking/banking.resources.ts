import { ResourceDecorator as Resource } from '@nitrostack/core';

import { BankingStateService } from './banking.service.js';

export class BankingResources {
  constructor(private readonly stateService: BankingStateService) {
    this.getAuditLogs = this.getAuditLogs.bind(this);
  }

  @Resource({ uri: 'banking://audit-logs', name: 'Audit Logs', description: 'Banking audit logs', mimeType: 'application/json' })
  async getAuditLogs(uri: string, ctx: any) {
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
