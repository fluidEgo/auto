import { McpApp, Module, ConfigModule } from '@nitrostack/core';
import { CalculatorModule } from './modules/calculator/calculator.module.js';
import { RetrievalModule } from './modules/retrieval/retrieval.module.js'; // Added import
import { BankingModule } from './modules/banking/banking.module.js';
import { SystemHealthCheck } from './health/system.health.js';

/**
 * Root Application Module
 * 
 * This is the main module that bootstraps the MCP server.
 * It registers all feature modules and health checks.
 */
@McpApp({
  module: AppModule,
  server: { 
    name: 'myth-server', 
    version: '1.0.0' 
  },
  logging: {
    level: 'info'
  }
})
@Module({
  name: 'app',
  description: 'Root application module',
  imports: [
    ConfigModule.forRoot(),
    CalculatorModule,
    RetrievalModule, // Added module here
    BankingModule
  ],
  providers: [
    SystemHealthCheck
  ]
})
export class AppModule {}