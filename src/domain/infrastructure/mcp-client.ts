/**
 * MCP Client
 * ==========
 * Connects to the NitroStack banking MCP server.
 *
 * Transport selection (based on environment):
 *   - Local / dev:    StdioClientTransport (spawns `npm run start` in mcp-server/)
 *   - Cloud / prod:   StreamableHTTPClientTransport (connects to MCP_SERVER_URL)
 *
 * Set MCP_SERVER_URL in your environment to enable cloud transport.
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const MCP_SERVER_URL = process.env.MCP_SERVER_URL;

function buildTransport() {
  if (MCP_SERVER_URL) {
    console.log(`[MCP] Using HTTP transport → ${MCP_SERVER_URL}`);
    return new StreamableHTTPClientTransport(new URL(`${MCP_SERVER_URL}/mcp`));
  }
  console.log('[MCP] Using stdio transport (local mcp-server/)');
  return new StdioClientTransport({
    command: 'npm',
    args: ['--prefix', 'mcp-server', 'run', 'start'],
  });
}

const client = new Client(
  { name: 'fingate-mcp-client', version: '1.0.0' },
  { capabilities: {} }
);

export const mcpClient = {
  connect: async () => {
    try {
      await client.connect(buildTransport());
    } catch (e) {
      console.error('MCP Connection error:', e);
    }
  },

  getTools: async () => {
    try {
      const res = await client.listTools();
      return res.tools;
    } catch {
      return [];
    }
  },

  callTool: async (options: { name: string; arguments: any; metadata?: any }) => {
    try {
      // Wrap arguments in a metadata envelope for audit traceability
      const secureArgs = {
        ...options.arguments,
        _meta: options.metadata,
      };

      const res = await client.callTool({ name: options.name, arguments: secureArgs });

      const content = res.content as any[];
      if (res.isError) {
        return {
          status: 'error',
          error: content?.length > 0 && content[0].type === 'text'
            ? content[0].text
            : 'Unknown error',
        };
      }

      if (content?.length > 0 && content[0].type === 'text') {
        try {
          return JSON.parse(content[0].text);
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
  },
};

// Auto-connect on import
mcpClient.connect().catch(console.error);