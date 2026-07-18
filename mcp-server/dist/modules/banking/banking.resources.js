var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { ResourceDecorator as Resource } from '@nitrostack/core';
export class BankingResources {
    stateService;
    constructor(stateService) {
        this.stateService = stateService;
        this.getAuditLogs = this.getAuditLogs.bind(this);
    }
    async getAuditLogs(uri, ctx) {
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
__decorate([
    Resource({ uri: 'banking://audit-logs', name: 'Audit Logs', description: 'Banking audit logs', mimeType: 'application/json' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], BankingResources.prototype, "getAuditLogs", null);
