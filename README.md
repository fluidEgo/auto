# FinGate MCP — Enterprise Compliance Gateway for Agentic Banking

**Track**: BFSI & FinTech  
**Target Regulation**: EU AI Act (Regulation 2024/1689) – Annex III High-Risk Systems Mandate

## Executive Summary
As the enforcement deadline for the EU AI Act approaches, financial institutions face a critical infrastructure crisis. While Model Context Protocol (MCP) servers have streamlined agent-to-data connectivity, standard MCP servers operate as unmonitored "open pipes." They lack the deterministic control, traceability, and human oversight required by law for high-risk financial processing (such as credit scoring and risk assessment).

**FinGate MCP** is an enterprise-grade protocol proxy layer designed to sit directly between orchestration clients and downstream banking tools. By enforcing structural validation, automated transaction security, and real-time human mediation directly onto the protocol's transport layer, FinGate MCP transforms open agent ecosystems into legally compliant architectures.

## Architecture

FinGate employs a domain-driven architectural design for immense scalability and clean separation of concerns:

- **Host App (`src/domain/`)**: A Next.js application that handles the protocol stream and routing.
  - **`agent/`**: Contains the pipeline logic, orchestrating AI generation and tool routing.
  - **`security/`**: Houses the Human-in-the-Loop (HITL) mediation flow and the Bayesian optimization threshold tuning.
  - **`infrastructure/`**: Handles external bounds (Prisma database, MCP clients).
  - **`interfaces/`**: Centralized TypeScript definitions decoupling domain logic.
- **MCP Server (`mcp-server/`)**: Built on **NitroStack**, containing banking tool definitions (e.g., Transfer Funds, Update Credit Limit) and Zod schema validations.

## Key Features

### 🛡️ Human-In-The-Loop (HITL) Mediation
High-risk operations (e.g., transfers over $10,000 or users with high risk scores) trigger an interception gate. The generator explicitly suspends the execution, dropping the connection gracefully. An out-of-band `/api/mediate` route prompts for human authorization (Approve/Deny) before an edge-native stream rehydrates the context and completes the process.

### 🧠 Autonomous Threshold Tuning
FinGate is equipped with a dynamic threshold engine utilizing **Bayesian Optimization** (via Beta distribution posteriors). Risk thresholds for operations automatically tune themselves dynamically based on historical approval/denial patterns, significantly reducing false-positive alerts while maintaining conservative 95th-percentile safety limits.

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

5. **Access the UI:**
   Open [http://localhost:3000](http://localhost:3000) in your browser.

### Running the Adversarial Pentest

To ensure your interception gates and thresholds correctly block unauthorized operations and parameter hallucination:

```bash
bun run scripts/pentest.ts
```

This runs a suite of adversarial payloads against the pipeline to verify the deterministic threshold intercepts successfully engage the HITL suspension protocol.

---
*Built for the Amritapuri Hackathon - BFSI & FinTech Track.*
