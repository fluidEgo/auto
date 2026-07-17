# ⚡ NitroStack

> Safe-by-Design MCP for Enterprise AI. Multi-agent pipeline with protocol-level safety enforcement.

<p align="center">
  <img src="https://img.shields.io/badge/NitroStack-v1.0-d97757?style=flat-square" />
  <img src="https://img.shields.io/badge/Safety-Protocol--Level-4a9e6e?style=flat-square" />
  <img src="https://img.shields.io/badge/Tests-58%20passing-4a9e6e?style=flat-square" />
  <img src="https://img.shields.io/badge/Docker-Ready-2a2724?style=flat-square" />
</p>

---

## The Problem

AI agents can write to databases, process payments, and trigger workflows. But LLMs are unpredictable — they hallucinate, loop, and bypass application-level guards. Application-level safety is not enough.

And large models (GPT-4, Claude) are expensive — $0.03-0.10 per query for agentic tasks.

## The Approach

**Small Language Models as Autonomous Agents** — Sub-10B parameter models can function as agents when properly orchestrated through a multi-agent pipeline with clear role separation and protocol-level safety enforcement.

Safety enforced inside the MCP server — the one component the LLM must pass through and cannot override.

```
LLM Agent → MCP Protocol → NitroStack Server → Tool Executor
                                │
                    ┌───────────┼───────────┐
                    ↓           ↓           ↓
              Idempotency  Mediation  Loop Detection
              (UUID keys)  (Approve)  (Hash+cooldown)
```

No prompt injection bypasses this. No hallucination overrides it. No loop overwhelms it.

---

## Three Pillars

**Idempotency** — Every state-changing operation requires a UUID v4 key. Same key + same args returns cached result. Missing key is rejected. Prevents duplicate charges, records, and emails under LLM retry loops.

**Mediation** — State-changing operations are held until the client approves. Your mediation handler is your policy engine — define rules for payments, collections, and risk levels.

**Loop Detection** — SHA-256 argument hashing detects 3+ identical calls. Automatic cooldown blocks further calls. Prevents runaway API costs and rate-limit bans.

---

## Multi-Agent Pipeline

Instead of a single LLM handling everything, NitroStack routes each request through three specialized local models:

```
User Input
    │
    ▼
Phase 1: Planner (deepseek-r1:1.5b)
    Decomposes query into execution steps (JSON DAG)
    Dynamic tool filtering keeps context under 15 tools
    │
    ▼
Phase 2: Executor (qwen2.5-coder:7b)
    Runs each step via ReAct loop with MCP tools
    Pruned transcript context prevents hallucination
    Fatal errors break the cascade immediately
    │
    ▼
Phase 3: Synthesizer (llama3.2:3b)
    Streams tokens live to the UI via SSE
    Constructs clean, human-readable final response
    │
    ▼
Response
```

### Hardening Features

- **Dynamic Tool Trimming** — Keyword-based filtering presents only relevant tools to the planner, preventing context compression in sub-10B models
- **Transcript Pruning** — Observations >1200 chars are truncated, prior step actions are compressed, total context capped at 6000 chars
- **Fatal Error Cascade** — `isFatalObservation()` detects mediation denials, server disconnections, missing collections, and loop blocks — immediately halting subsequent steps
- **SSE Streaming** — Phase 3 tokens stream live to the browser; no waiting for full synthesis
- **Live Reasoning** — Executor `<thought>` tags render in the UI as each step executes
- **Chaos Test Suite** — 21 assertions across 3 diagnostic tests validating edge cases

### SLM as Agentic AI

This system proves that small language models (sub-10B parameters) can function as autonomous agents:

| Agentic Capability | Implementation |
|-------------------|----------------|
| **Planning** | Planner decomposes goals into step-by-step execution plans |
| **Reasoning** | Executor uses ReAct protocol (thought → action → observation) |
| **Tool Use** | Autonomous MCP tool selection and invocation |
| **Memory** | Persistent long-term memory auto-injected into planning context |
| **Learning** | Agent autonomously decides when to store user preferences |
| **Self-Correction** | Fatal error detection breaks execution cascade, skips bad steps |
| **Escalation** | Agent-initiated HITL when confused or ambiguous |
| **Context Management** | Transcript pruning + tool filtering for SLM context windows |
| **Multi-Agent Coordination** | 3 specialized agents with clear interfaces |
| **Safety Boundaries** | Protocol-level enforcement agents cannot bypass |

**Why SLMs work here:** Each model does ONE thing well (planning OR reasoning OR synthesis), avoiding the multitasking failures that plague single-model agents.

### Human-in-the-Loop Handoff

The agent can intentionally escalate to the user when it's confused:

```
User: "Deploy the thing"
  │
  ▼
Phase 1: Planner detects ambiguity → plans ask_human_clarification step
Phase 2: Executor calls the tool → pipeline PAUSES
  │
  ▼
UI: ┌─ Agent needs your input ────────────────────────────────┐
    │ I don't know which service to deploy. Which one?        │
    │                                                         │
    │ [frontend]  [api-server]  [database]                   │
    │ ┌────────────────────────────────────┐ [Send]          │
    │ │ Or type your answer…              │                  │
    │ └────────────────────────────────────┘                  │
    └─────────────────────────────────────────────────────────┘
  │
  ▼
User clicks "api-server" → execution resumes with that context
```

The `ask_human_clarification` tool supports free-text answers and pre-defined option buttons. The planner is instructed to only use this tool when it genuinely cannot proceed — not as a substitute for querying available tools.

### Inference Telemetry

Every LLM call is instrumented with performance tracking:

```
┌─ Planner (deepseek-r1:1.5b) ─────────────────────┐
│  TTFT: 850ms  ·  Throughput: 42 tok/s  ·  ✓     │
└───────────────────────────────────────────────────┘
┌─ Executor (qwen2.5-coder:7b) ────────────────────┐
│  TTFT: 320ms  ·  Throughput: 67 tok/s  ·  ✓     │
└───────────────────────────────────────────────────┘
┌─ Synthesizer (llama3.2:3b) ──────────────────────┐
│  TTFT: 180ms  ·  Throughput: 89 tok/s  ·  ✓     │
└───────────────────────────────────────────────────┘
```

**Thresholds** (configurable):
- Planner TTFT > 2s → warning (model struggling with context)
- Synthesizer < 15 tok/s → warning (generation bottleneck)
- Any phase error rate > 20% → critical alert

Metrics surface in the Audit & Telemetry dashboard tab with per-phase stats (avg/p50/p95 TTFT, tokens/sec, success rate, total tokens) and a live alert feed.

---

## Long-Term Memory

The system remembers user preferences, facts, and instructions across sessions:

```
User: "I prefer my invoices paid using the corporate card ending in 4242"
  │
  ▼
Phase 1: Planner sees existing memories + plans an append_core_memory step
Phase 2: Executor calls append_core_memory → stored to disk
  │
  ▼
[Next session]
Phase 1: Planner receives core memory including the payment preference
         → Automatically uses corporate card in payment tool arguments
```

**Memory tools** (available to the Executor):
- `read_core_memory` — Read stored memories by category
- `append_core_memory` — Store a new preference, fact, or instruction
- `search_memory` — Keyword search across all memories
- `forget_memory` — Delete a specific memory (requires mediation)
- `memory_stats` — Memory store statistics

**Automatic injection**: Before Phase 1, the system reads all core memories and injects them into the Planner's context. The Planner uses this to inform its execution plan without asking the user to repeat themselves.

**Persistence**: Memories are stored in a local JSON file (`data/core_memory.json`) and survive server restarts. Near-duplicate detection prevents redundant entries.

---

## What's Included

```
nitrostack/
├── safe-mcp-server/          The safety engine (TypeScript, MCP SDK)
│   ├── Idempotency enforcement
│   ├── Client-side mediation
│   ├── Loop detection + cooldown
│   ├── Full audit trail
│   ├── Long-term memory (5 memory tools)
│   ├── HITL clarification handoff
│   ├── 37 passing tests
│   └── Dockerfile
│
├── safe-mcp-client/          The web interface (Next.js 14)
│   ├── Three-phase multi-agent pipeline
│   │   ├── Planner (deepseek-r1:1.5b)
│   │   ├── Executor (qwen2.5-coder:7b)
│   │   └── Synthesizer (llama3.2:3b)
│   ├── Transcript pruning + fatal cascade
│   ├── Dynamic tool filtering
│   ├── SSE streaming responses
│   ├── Inference telemetry (TTFT, tok/s per model)
│   ├── HITL clarification UI (pause + resume)
│   ├── Real-time mediation (approve/deny)
│   ├── Audit + telemetry dashboard
│   ├── 21 chaos test assertions
│   └── Dockerfile + docker-compose
│
└── docker-compose.yml        Full stack deployment
```

---

## Quick Start

```bash
# Docker
cp safe-mcp-client/.env.example safe-mcp-client/.env
# Add your OPENAI_API_KEY
docker-compose up -d

# Development
cd safe-mcp-server && npm install && npm run build && npm start
cd safe-mcp-client && npm install && npm run dev
```

### Verify

```bash
# Server tests
cd safe-mcp-server && npm test           # 37 tests (23 safety + 14 memory)

# Chaos tests
cd safe-mcp-client && npm run test:chaos # 21 assertions (3 scenarios)
```

### Chaos Test Cases

| Test | Validates | Assertions |
|------|-----------|-----------|
| **A: Out-of-Bounds Query** | Planner returns `[]` when no tools match | 3 |
| **B: Tool Error Cascade** | Fatal errors break loop, Synthesizer explains | 8 |
| **C: Mediation Rejection** | Denials propagate, skip steps, truncation works | 10 |

---

## In Practice

```
You: "Process a $5,000 payment to vendor-acme"

Phase 1 → Planner decomposes: 1 step (process_payment)
Phase 2 → Executor calls tool → mediation banner appears
          ┌─ Approval required ──────────────────────────────┐
          │ critical · process_payment    nitrostack-safe    │
          │ amount: 5000, currency: "USD"                    │
          │ [ ✓ Approve ]    [ ✗ Deny ]                     │
          └──────────────────────────────────────────────────┘
Phase 3 → Tokens stream live: "Payment processed. TXN-A4F8C2."
```

Same payment with same idempotency key → cached result, no double charge. Same query 3 times → blocked with cooldown. Denied mediation → fatal break, subsequent steps skipped, Synthesizer explains clearly.

---

## Audit Trail

```
Status   Tool                    Risk      Type     Time
──────────────────────────────────────────────────────────
ok       db_query                low       read     10:30:01
ok       db_write                medium    write    10:30:04
denied   process_payment         critical  payment  10:30:08
ok       process_payment         critical  payment  10:30:15
loop     db_query                low       read     10:30:22
```

Every operation logged for SOC 2, HIPAA, and GDPR compliance.

---

## Enterprise Comparison

| | Vanilla MCP | App-level guards | NitroStack |
|---|---|---|---|
| Safety location | None | App code | Protocol layer |
| LLM can bypass? | — | Yes | No |
| Idempotency | Manual | Per-endpoint | Protocol-level |
| Mediation | None | Per-route | Every state change |
| Loop protection | None | Rate limiter | Hash-based |
| Audit trail | None | Custom | Built-in |
| Multi-agent | — | — | 3-phase pipeline |
| Context pruning | — | — | Auto-truncation |
| Streaming | — | — | SSE live tokens |
| Error cascade | — | — | Fatal break |
| HITL handoff | — | — | Agent-initiated clarification |
| Telemetry | — | — | Per-model TTFT + tok/s |

---

## Deployment

```bash
docker-compose up -d
```

Behind Nginx:
```nginx
location / {
    proxy_pass http://localhost:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection 'upgrade';
}
```

---

## Extending

**Add a tool:**
```typescript
{ name: "send_email", safetyMetadata: { operationType: "execute", riskLevel: "medium", requiresMediation: true, requiresIdempotency: true } }
```

**Custom policy:**
```typescript
if (request.arguments.amount > 5000) return { decision: "denied", reason: "CFO approval required" };
```

**Custom fatal pattern:**
```typescript
// In transcript-pruner.ts — add patterns to isFatalObservation()
/my-custom-fatal-condition/i
```

**Production store:** Swap `InMemoryIdempotencyStore` for Redis — the interface stays the same.

---

## License

MIT
