# FinGate MCP Server

The `mcp-server/` directory contains a Model Context Protocol server built with `@nitrostack/core`.

## MCP Architectural Components

A complete MCP codebase handles the following responsibilities, all represented within this directory:

### 1. Capabilities Declaration
The server's capabilities are explicitly defined via decorators on the root module:
- `mcp-server/src/app.module.ts`: Uses `@McpApp` and `@Module` to declare the application structure.

### 2. Transport Layer
- `mcp-server/src/index.ts`: The entry point instantiates the server via `McpApplicationFactory`. Nitrostack automatically negotiates standard input/output (stdio) or HTTP Server-Sent Events (SSE) based on the environment configuration.

### 3. Tools
Executable functions exposed to the AI, accompanied by description and schema.
- `mcp-server/src/modules/banking/banking.tools.ts`: Defines business operations (e.g., `transfer_funds`) using the `@Tool` decorator.

### 4. Validation & Error Handling
Tools rely on strict runtime validation before execution.
- `mcp-server/src/modules/banking/banking.schemas.ts`: Defines Zod schemas ensuring LLM-generated arguments exactly match expected types, preventing malformed execution.

### 5. Resources
Read-only contextual endpoints.
- `mcp-server/src/modules/banking/banking.resources.ts`: Defines resources (e.g., `banking://audit-logs`) using `@Resource`.

### 6. Prompts
Reusable instruction templates.
- `mcp-server/src/modules/banking/banking.prompts.ts`: Uses `@Prompt` to define standard structured prompts for the host.

### 7. Manifest Configuration
- `mcp-server/package.json`: Defines the launch commands and dependencies required by host applications (like Claude Desktop or FinGate Client) to spin up the server.
