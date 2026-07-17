import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
  command: 'npm',
  args: ['--prefix', 'mcp-server', 'run', 'start'],
});

const client = new Client(
  {
    name: 'myth-mcp-client',
    version: '1.0.0',
  },
  {
    capabilities: {},
  }
);

export const mcpClient = {
  connect: async () => {
    try {
      // Connect in background
      await client.connect(transport);
    } catch (e) {
      console.error('MCP Connection error:', e);
    }
  },
  getTools: async () => {
    try {
      const res = await client.listTools();
      return res.tools;
    } catch (e) {
      return [];
    }
  },
  callTool: async (options: { name: string; arguments: any; metadata?: any }) => {
    try {
      const res = await client.callTool({
        name: options.name,
        arguments: options.arguments,
      });

      if (res.isError) {
        return {
          status: 'error',
          error: res.content && res.content.length > 0 && res.content[0].type === 'text'
            ? res.content[0].text
            : 'Unknown error',
        };
      }

      if (res.content && res.content.length > 0 && res.content[0].type === 'text') {
        try {
          return JSON.parse(res.content[0].text);
        } catch {
          return { status: 'error', error: 'Failed to parse JSON response' };
        }
      }

      return { status: 'error', error: 'No text content in response' };
    } catch (e) {
      return {
        status: 'error',
        error: e instanceof Error ? e.message : 'Unknown execution error',
      };
    }
  }
};

// Auto-connect on import
mcpClient.connect().catch(console.error);