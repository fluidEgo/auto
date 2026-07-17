import { McpClientFactory } from '@nitrostack/client';

// This connects your Next.js brain to your MCP tool-chest
export const mcpClient = McpClientFactory.create({
  transport: 'stdio', 
  command: 'npm',
  args: ['--prefix', 'mcp-server', 'run', 'start'],
});

// Auto-connect on import
mcpClient.connect().catch(console.error);