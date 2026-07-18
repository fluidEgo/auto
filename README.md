# FinGate MCP — Enterprise Compliance Gateway for Agentic Banking

**Track:** BFSI & FinTech  
**Target Regulation:** EU AI Act (Regulation 2024/1689) – Annex III High-Risk Systems Mandate

## Executive Summary
As the enforcement deadline for the EU AI Act approaches, financial institutions face a critical infrastructure crisis. While Model Context Protocol (MCP) servers have streamlined agent-to-data connectivity, standard MCP servers operate as unmonitored "open pipes." They lack the deterministic control, traceability, and human oversight required by law for high-risk financial processing (such as credit scoring and risk assessment).

FinGate MCP is an enterprise-grade protocol proxy layer designed to sit directly between orchestration clients and downstream banking tools. By enforcing structural validation, automated transaction security, and real-time human mediation directly onto the protocol's transport layer, FinGate MCP transforms open agent ecosystems into legally compliant architectures.

## Architecture
FinGate employs a domain-driven architectural design for immense scalability and clean separation of concerns:

- **Host App (`src/domain/`)**: A Next.js application that handles the protocol stream and routing.
  - `agent/`: Contains the pipeline logic, orchestrating AI generation and tool routing.
  - `security/`: Houses the Human-in-the-Loop (HITL) mediation flow and the Bayesian optimization threshold tuning.
  - `infrastructure/`: Handles external bounds (Prisma database, MCP clients).
  - `interfaces/`: Centralized TypeScript definitions decoupling domain logic.
- **MCP Server (`mcp-server/`)**: Built on NitroStack, containing banking tool definitions (e.g., Transfer Funds, Update Credit Limit) and Zod schema validations.

## Key Features

### 🛡️ Human-In-The-Loop (HITL) Mediation
High-risk operations (e.g., transfers over $10,000 or users with high risk scores) trigger an interception gate. The generator explicitly suspends the execution, dropping the connection gracefully. An out-of-band `/api/mediate` route prompts for human authorization (Approve/Deny) before an edge-native stream rehydrates the context and completes the process.

### 🧠 Autonomous Threshold Tuning
FinGate is equipped with a dynamic threshold engine utilizing Bayesian Optimization (via Beta distribution posteriors). Risk thresholds for operations automatically tune themselves dynamically based on historical approval/denial patterns, significantly reducing false-positive alerts while maintaining conservative 95th-percentile safety limits.

### 🔒 Cryptographic Intent Verification
To prevent prompt injection and man-in-the-middle exploits altering what the human authorized, the architecture features SHA-256 intent hashing. The parameters displayed to the human for approval are cryptographically mapped to the exact parameters passed to the banking backend.

### 📜 Immutable Audit Logging
A crucial element of the compliance pitch. FinGate features persistent, non-repudiable audit trails via a SQLite Prisma model (`MediationLog`). Every high-risk intervention, including user actions and parameter hashes, is immutably logged for reporting and regulatory compliance.

## Getting Started

### Prerequisites
- Node.js (v20+)
- Bun (`npm install -g bun`)
- Prisma CLI

### Setup

1. **Install Dependencies:**
   ```bash
   bun install
   ```

2. **Initialize Database:**
   ```bash
   bunx prisma db push
   bunx prisma generate
   ```

3. **Start the MCP Server (Terminal 1):**
   ```bash
   cd mcp-server
   npm run dev
   ```

4. **Start the Host Application (Terminal 2):**
   ```bash
   # From the root directory
   bun run dev
   ```

5. **Access the UI:** Open `http://localhost:3000` in your browser.

## Running the Adversarial Pentest
To ensure your interception gates and thresholds correctly block unauthorized operations and parameter hallucination:

```bash
bun run scripts/pentest.ts
```
This runs a suite of adversarial payloads against the pipeline to verify the deterministic threshold intercepts successfully engage the HITL suspension protocol.

---

## 👥 The 4-Person Codebase Roles (Hackathon Workload Division)

### 💻 Person 1: Backend & Protocol Engineer (Infrastructure Lead)
- **Target Files:** `mcp-server/src/app.module.ts`, `mcp-server/src/modules/`
- **Responsibility:** Replicates the clean structural design found in `calculator.module.ts` to build a dedicated compliance or banking module. Uses Nitrostack decorators (`@Module`, `@Tool`, `@Resource`) to register enterprise tools like `execute_loan_payout`.

### 🧠 Person 2: Orchestration Pipeline Engineer (Logic Lead)
- **Target Files:** `src/lib/pipeline.ts`, `mcp-server/src/modules/retrieval/retrieval.tools.ts`
- **Responsibility:** Implements the core multi-turn logic loops. Fills out the placeholder stubs with the ReAct execution loop, programmatic input/output parameter truncations, and the asynchronous state pauses.

### 🎨 Person 3: Widget & UI/UX Developer (Frontend Lead)
- **Target Files:** `mcp-server/src/widgets/app/`, `src/components/ui/`
- **Responsibility:** Customizes the user interface utilizing the framework's custom hooks. Modifies the layout components to process incoming tokens and builds the modal window that locks the screen during mediation events.

### ⚖️ Person 4: Data Architect, QA & Regulatory Pitch Lead (Compliance Lead)
- **Target Files:** `db/custom.db`, `prisma/schema.prisma`, `scripts/`
- **Responsibility:** Sets up mock banking ledger databases, crafts systemic prompt injection vectors to test the guardrails, verifies hardware metrics via `system.health.ts`, and aligns the final pitch slides to the EU AI Act.

## 🏁 The 4 Parallel Development Phases
`PHASE 1: Foundation` ──► `PHASE 2: Logic & Capping` ──► `PHASE 3: Mediation` ──► `PHASE 4: Stress-Test & Pitch`

### Phase 1: Foundation & API Schemas
- **Person 1:** Creates `mcp-server/src/modules/banking/`. Defines the Zod input validation objects for tools like `update_credit_limit` and `transfer_funds`.
- **Person 2:** Sets up the foundational workflow stubs inside the pipeline runner, verifying connection stability with the local server configurations.
- **Person 3:** Navigates to the widget views and hooks up the `useWidgetSDK()` tool instance parameters to verify data can stream into the components.
- **Person 4:** Generates synthetic client data records (credit histories, debt balances, and risk scores) inside the local database.

### Phase 2: Defensive Rules & Truncation
- **Person 1:** Connects the data query tools directly to the schema layout, ensuring the proxy serves the correct data endpoints safely.
- **Person 2:** Codes the truncation engine. Sets up characters ceilings and array slices to prevent long database logs from overwhelming the context window.
- **Person 3:** Designs the financial layout views inside `page.tsx`. Uses UI primitives like `alert.tsx` and `badge.tsx` to handle visual layout modes.
- **Person 4:** Validates that the background checks running in `system.health.ts` show the application handles high volumes safely under 16GB memory limits.

### Phase 3: The Interception Gate & UI Lockdown
- **Person 1 & 2:** Collaborate to intercept the execution pipeline. If a high-risk tool is called, the system yields a `mediation_required` event payload and suspends the processing task completely.
- **Person 3:** Programs the responsive frontend overlay. When the interface detects the `mediation_required` status flag, it completely freezes inputs and presents an "Approve Financial Compliance" authorization step.
- **Person 4:** Tests the `schemaGuardrail` by running active injection attacks (e.g., trying to trick parameters into running unauthorized text), ensuring the system forces strict value resets.

### Phase 4: System Integration & Amritapuri Pitch Execution
- **Person 1, 2, & 3:** Perform comprehensive integration runs. They track the end-to-end user path: `Request -> Cache Check -> Extraction Guardrail -> Mediation Intercept -> Idempotent Database Write`.
- **Person 4:** Finalizes the hackathon submission materials. Builds a high-impact presentation slide demonstrating that the project's mediation pause, guardrail matrix, and debug audit tables directly satisfy the requirements of the looming August 2, 2026 deadline.
