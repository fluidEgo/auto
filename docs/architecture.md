# FinGate Architecture

FinGate is structured as a scalable, domain-driven enterprise application. It bridges traditional React/Next.js frontend paradigms with a specialized Model Context Protocol (MCP) server for compliant LLM interactions.

## Directory Structure

- `docs/`: Architectural documentation and API references.
- `scripts/`: Automation scripts for pentesting, building, and deployment.
- `tests/`: Unit and integration test suites.
- `src/`: The core Next.js Host/Gateway application.
  - `src/app/`: Next.js App Router (UI routes, API endpoints).
  - `src/components/`: React UI components.
  - `src/hooks/`: React hooks for stream management and UI state.
  - `src/domain/`: Domain-driven logic, decoupled from framework specifics.
    - `agent/`: AI pipeline loop, LLM adapters, prompt templates.
    - `security/`: Human-in-the-loop (HITL) mediation, cryptographic intent verification, Bayesian thresholds.
    - `infrastructure/`: Database connections, MCP client connections.
    - `interfaces/`: Centralized TypeScript contracts.
- `mcp-server/`: The backend MCP server implementing enterprise capabilities (e.g., banking modules).
- `prisma/`: Database schemas and migrations.
