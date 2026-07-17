# ⚡ NitroStack MCP Client

> Multi-agent web interface for MCP servers with protocol-level safety, SSE streaming, and production-grade hardening.

---

## Overview

A refined chat interface powered by a **three-phase agentic pipeline** that proves small language models (sub-10B parameters) can function as autonomous agents when properly orchestrated:

- **Planner** (deepseek-r1:1.5b) — Autonomous goal decomposition into step-by-step execution plans
- **Executor** (qwen2.5-coder:7b) — ReAct reasoning with autonomous tool use and memory access
- **Synthesizer** (llama3.2:3b) — Natural language response composition with SSE streaming

Each agent does ONE thing well, avoiding the multitasking failures that plague single-model agents.

---

## Architecture

```
User Message
    │
    ▼
┌─ api/chat/route.ts ──────────────────────────────────┐
│                                                       │
│  Phase 1: Planner (deepseek-r1:1.5b)                 │
│    ├─ Dynamic tool filtering (keyword relevance)     │
│    └─ JSON execution plan                            │
│                                                       │
│  Phase 2: Executor (qwen2.5-coder:7b)                │
│    ├─ Per-step ReAct loop (<thought> + <action>)     │
│    ├─ Pruned transcript context (max 6000 chars)     │
│    ├─ mcpManager.callTool() → safety pipeline        │
│    └─ Fatal error detection → cascade break          │
│                                                       │
│  Phase 3: Synthesizer (llama3.2:3b)                  │
│    └─ SSE streaming tokens → browser                 │
│                                                       │
└───────────────────────────────────────────────────────┘
```

### Long-Term Memory

Before Phase 1, the system fetches stored core memories from the MCP server and injects them into the Planner's context. This means the system remembers user preferences, facts, and instructions across sessions:

```
Session 1: "I prefer corporate card for payments"
  → Executor stores memory via append_core_memory

Session 2: "Pay the $500 invoice"
  → Planner sees stored preference → uses corporate card automatically
```

The Planner is instructed to include `append_core_memory` steps when the user states something worth remembering. The Executor can also call `read_core_memory` during execution to recall specific facts.

### Fallback

If local Ollama models are unreachable, the system falls back to the configured LLM provider (OpenAI/Ollama/custom) using a single-model tool-calling loop. Safety pipeline applies regardless.

---

## Features

**Chat** — Messages with expandable execution plans (step completion dots) and tool call cards showing reasoning, arguments, results, and safety metadata.

**SSE Streaming** — Phase 3 response tokens stream live to the browser. No loading spinner while synthesis runs.

**Live Reasoning** — Executor `<thought>` tags render inside tool call cards, showing the agent's step-by-step reasoning.

**HITL Clarification** — When the agent can't determine the right action, it pauses execution and asks the user for clarification via an inline input card. Supports free-text answers and pre-defined option buttons. Execution resumes automatically once the user responds.

**Inference Telemetry** — Every LLM call tracked: TTFT (time to first token), tokens/second, prompt/completion token counts, success rate. Per-phase dashboard with p50/p95 latency, throughput alerts, and live call log.

**Mediation** — Subtle banner appears when operations need approval. Approve/Deny inline. Denials trigger fatal cascade break.

**Audit Log** — Clean table of every operation with status, tool, risk, type, and time. Live statistics.

**Multi-Server** — Connect multiple MCP servers. Each gets its own safety policy.

**Any LLM** — OpenAI, Ollama, Azure, Groq, or any OpenAI-compatible API.

---

## Hardening

### Transcript Pruning

As Phase 2 executes multiple steps, the transcript grows. `pruneTranscriptForExecutor()` keeps context dense:

- Observations >1200 chars → truncated with head+tail preservation
- Prior step actions → idempotency keys stripped, long strings compressed
- Total transcript → capped at 6000 chars
- Prior steps → limited to 8 most recent

### Fatal Error Cascade

`isFatalObservation()` detects errors that should halt execution:

| Pattern | Example |
|---------|---------|
| Mediation denied | "Operation denied by user" |
| Server disconnected | "Server 'X' not connected" |
| Tool not found | "Tool not found: compile_kernel" |
| Collection not found | "Collection 'payments' does not exist" |
| Loop blocked | "Loop detected — call blocked" |
| Idempotency conflict | "Idempotency key conflict" |

When detected, subsequent steps are skipped with synthetic transcript entries, and the Synthesizer explains the failure to the user.

### Dynamic Tool Filtering

`filterToolsForQuery()` scores tools by keyword relevance to the user's message:

- Extracts keywords (stop-word filtered)
- Scores by name match (2x weight), description match, server name, partial/stem match
- Always includes read tools
- Caps at 15 tools
- `formatToolsCompact()` produces dense single-line descriptions

### Inference Telemetry

Every `callLLM` and `callLLMStreaming` invocation is wrapped with telemetry that records:

- **TTFT** — Time from request start to first response byte
- **Tokens/Second** — Generation throughput (completion tokens / generation time)
- **Token Counts** — Prompt and completion tokens (from API or estimated)
- **Success/Error** — Whether the call succeeded

Data flows to `TelemetryStore` (in-memory, 500 entry ring buffer) and is exposed via `GET /api/telemetry` which returns per-phase stats, threshold-based alerts, and recent call history.

**Alert thresholds** (configurable in `TelemetryAlertConfig`):

| Phase | Max TTFT | Min tok/s |
|-------|----------|-----------|
| Planner | 2000ms | 20 tok/s |
| Executor | 1500ms | 25 tok/s |
| Synthesizer | 1000ms | 15 tok/s |

### Chaos Test Suite

Three diagnostic tests with 21 assertions:

```bash
npm run test:chaos
```

| Test | Validates |
|------|-----------|
| A: Out-of-Bounds Query | Planner returns `[]` for non-tool queries |
| B: Tool Error Cascade | Fatal errors break loop, Synthesizer explains |
| C: Mediation Rejection | Denials propagate, steps skip, truncation works |

---

## Quick Start

```bash
npm install
cp .env.example .env.local
# Add your OPENAI_API_KEY (fallback model)
npm run dev
# Open http://localhost:3000
```

### Docker

```bash
docker build -t nitrostack-client .
docker run -p 3000:3000 -e OPENAI_API_KEY=sk-... nitrostack-client
```

---

## Connecting Servers

Go to **Servers** → **Add server**:

```
Name:      nitrostack-safe
Command:   node
Arguments: /path/to/safe-mcp-server/dist/index.js
```

### Multi-Agent Model Config

Go to **Settings** → **Multi-Agent Pipeline**:

| Phase | Default Model | Base URL |
|-------|--------------|----------|
| Planner | `deepseek-r1:1.5b` | `http://localhost:11434/v1` |
| Executor | `qwen2.5-coder:7b` | `http://localhost:11434/v1` |
| Synthesizer | `llama3.2:3b` | `http://localhost:11434/v1` |

---

## API Reference

### `POST /api/chat`

Non-streaming: returns JSON with `{ content, toolCalls, plan, phases }`.

### `POST /api/chat?stream=true`

SSE streaming. Event types:

```
event: phase    data: { type: "planning"|"executing"|"synthesizing", ... }
event: token    data: "partial text token"
event: done     data: { content, toolCalls, plan, sessionId }
event: error    data: { error: "message" }
```

### `GET/POST /api/servers` — Server CRUD
### `GET/POST /api/mediation` — Pending approvals + respond
### `GET/POST /api/clarification` — HITL: pending questions + respond
### `GET /api/audit?limit=100` — Audit log + stats
### `GET/POST /api/settings` — LLM configuration

---

## Architecture

```
src/
├── app/
│   ├── page.tsx                    976 lines — Full UI + SSE client
│   ├── layout.tsx                   25 lines — Root layout + Inter font
│   ├── globals.css                 491 lines — Design system (warm palette)
│   └── api/
│       ├── chat/route.ts           167 lines — SSE streaming + JSON modes
│       ├── servers/route.ts         55 lines — Server CRUD
│       ├── mediation/route.ts       37 lines — Approve/deny
│       ├── audit/route.ts           24 lines — Log + stats
│       ├── telemetry/route.ts       39 lines — Inference metrics + alerts
│       └── settings/route.ts        24 lines — LLM config
└── lib/
    ├── multi-agent-provider.ts     754 lines — Three-phase orchestrator
    ├── transcript-pruner.ts        238 lines — Context pruning + fatal detection
    ├── telemetry.ts                283 lines — Inference telemetry + alerting
    ├── hitl-handler.ts             157 lines — Human-in-the-loop clarification store
    ├── tool-filter.ts              194 lines — Dynamic keyword tool filtering
    ├── prompts.ts                  117 lines — Phase system prompts
    ├── llm-provider.ts             281 lines — Single-model fallback
    ├── mcp-client.ts               641 lines — Multi-server MCP manager
    └── types.ts                    239 lines — Shared types
```

---

## Deployment

### Docker Compose (full stack)

```bash
docker-compose up -d
```

### Behind Nginx

```nginx
location / {
    proxy_pass http://localhost:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection 'upgrade';
    proxy_buffering off;           # Required for SSE
    proxy_cache off;               # Required for SSE
}
```

---

## License

MIT
