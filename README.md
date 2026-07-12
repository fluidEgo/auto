# auto — SLM Agent with MCP Tools

A research-grounded, debug-friendly **Tool-RAG agent** for local small language models. Two interfaces: a **Next.js web UI** with pipeline debug panels, and a **Python terminal client** (`auto`) with human-in-the-loop safety.

Built for 10–16 GB RAM systems running Ollama models from 1.5B to 8B parameters.

---

## Architecture

```
                    ┌─────────────────────────────────┐
                    │       User Message               │
                    └──────────┬──────────────────────┘
                               │
                               ▼
┌──────────┐   ┌────────────┐   ┌──────────┐   ┌────────────┐
│  ROUTE   │──▶│  EXTRACT   │──▶│  EXECUTE  │──▶│ SYNTHESIZE │
│          │   │  (JIT      │   │  (real    │   │  (streamed  │
│ Classify │   │   schema   │   │   tool    │   │   response) │
│ + KW     │   │   inject)  │   │   call)   │   │             │
│ fallback │   │            │   │           │   │             │
└──────────┘   └────────────┘   └──────────┘   └────────────┘
  ~50 tokens     ~80 tokens        varies         ~100 tokens
```

**Just-In-Time schema injection** — routing sees only tool names (not full schemas); extraction receives **one** tool schema at a time. Each LLM call stays under ~100 tokens, which is critical for small models where context degradation is the primary failure mode.

| Step | Purpose | LLM Call | Tokens |
|------|---------|----------|--------|
| **Route** | Classify intent → `TOOL:<name>` or `DIRECT_ANSWER` | Yes (temp=0.0) | ~50 |
| **Extract** | Inject selected tool's schema → JSON arguments | Yes (temp=0.0) | ~80 |
| **Execute** | Run tool → structured result | No | 0 |
| **Synthesize** | Tool output → human-readable response (streamed) | Yes | ~100 |

If JSON extraction fails, a **3-attempt cascade** runs: standard prompt → correction prompt with broken output → minimal direct instruction. A **keyword fallback** catches routing failures when the model hallucinates.

---

## What's New (v2)

The original prototype had 3 demo/fake tools. This version has **7 real, functional tools** and a **standalone Python MCP client**.

### Tools (Next.js)

| Tool | Input | What It Does |
|------|-------|-------------|
| `web_search` | `{ query: string }` | Real web search via DuckDuckGo (no API key needed) |
| `fetch_url` | `{ url: string }` | Fetches a web page, strips HTML, extracts readable text |
| `get_weather` | `{ location: string }` | Real-time weather via wttr.in (no API key needed) |
| `execute_code` | `{ code: string, language?: "python" \| "javascript" }` | Runs code in a sandboxed subprocess (15s timeout) |
| `calculate_math` | `{ expression: string }` | Evaluates math expressions (supports sqrt, sin, cos, log, etc.) |
| `read_file` | `{ path: string }` | Reads files from the project directory (path traversal blocked) |
| `list_directory` | `{ path?: string }` | Lists files/folders in a project directory |

### `auto` — Python MCP Client

A standalone terminal client at `scripts/auto.py` with:

- **MCP Bridge** — Connect to local MCP servers via `stdio` using the official `mcp` SDK
- **Schema Stripper** — Aggressively prunes MCP tool schemas (removes descriptions, optional fields, metadata) for 60–80% token savings
- **Defensive JSON Parser** — 4-strategy extraction (direct → code block → brace matching → KV reconstruction) handles SLM formatting drift
- **Human-in-the-Loop Safety Gate** — Every tool call halts for `[A]pprove / [D]eny / [M]odify` before execution
- **Token Truncator** — Caps MCP responses at 2000 chars to prevent context window OOM on constrained hardware
- **Telemetry bar** — Shows active model, context utilization %, tool approval counts, MCP server status

---

## Research Basis

This implementation is grounded in recent peer-reviewed work on SLM agent architectures:

- **[arXiv 2512.15943]** "Small Language Models for Efficient Agentic Tool Calling" (Dec 2024) — Task-specific schema pruning fundamentally outperforms scale-based approaches. A 350M fine-tuned SLM beat several fine-tuned LLMs on tool use. Motivates aggressive JIT schema stripping.
- **[arXiv 2509.18970]** "LLM-based Agents Suffer from Hallucinations: A Survey" (Sep 2025) — Agents hallucinate tool selections and simulate outputs before execution. Motivates the defensive parser, "proposal mindset" system prompt, and HITL safety gate.
- **Tool-RAG paradigm** (2024) — Just-in-time schema injection reduces system prompt token weight by 60–80% vs. full schema injection.
- **Context window saturation** — Models under 8B degrade sharply above 70–80% context fill. Motivates aggressive response truncation to prevent OOM on 10–16 GB RAM.

---

## Prerequisites

- **Node.js 18+** (or Bun) and **Python 3.11+**
- **Ollama** — [install](https://ollama.com) and pull at least one model

```bash
# Install Ollama (macOS / Linux)
curl -fsSL https://ollama.com/install.sh | sh

# Pull a model (1.5B for speed, 3-8B for better accuracy)
ollama pull qwen2.5-coder:1.5b

# Ollama runs as a background service on port 11434
ollama serve
```

---

## Quick Start — Web UI

```bash
# 1. Install dependencies
npm install

# 2. Start the dev server
npm run dev
```

Open **http://localhost:3000**. You'll see:

1. **Ollama URL field** — pre-filled with `http://localhost:11434`
2. **Connect button** — click it to detect models
3. **Model dropdown** — pick a model (smallest first for speed)
4. **Chat input** — type a message and hit Enter

If Ollama isn't running, you'll see a clear red error — no fake simulation.

### Quick prompts to try

- "What's the weather in Tokyo?" → `get_weather`
- "Search the web for latest AI news" → `web_search`
- "Calculate 2^10 + sqrt(144)" → `calculate_math`
- "List files in src/lib" → `list_directory`
- "Run Python: print([x**2 for x in range(10)])" → `execute_code`

---

## Quick Start — Python `auto`

```bash
# Install Python deps (mcp SDK + httpx)
pip install mcp httpx --break-system-packages

# Run with auto-detected model
python scripts/auto.py

# Run with a specific model
python scripts/auto.py -m qwen2.5-coder:1.5b

# Run with an MCP server
python scripts/auto.py -m deepseek-r1:1.5b --mcp "python /path/to/mcp_server.py"

# Full options
python scripts/auto.py --help
```

### REPL commands

| Command | Action |
|---------|--------|
| `/quit`, `/exit` | Exit |
| `/clear` | Clear conversation history |
| `/status` | Show telemetry (model, context %, tool approvals) |

### `auto` CLI options

```
--url,  -u URL    Ollama base URL (default: http://localhost:11434)
--model, -m NAME  Ollama model name (default: auto-detect smallest)
--mcp CMD         Add an MCP server: --mcp "python server.py"
--help,  -h       Show usage
```

---

## Project Structure

```
src/                              # Next.js web UI
├── app/
│   ├── api/
│   │   ├── chat/route.ts         # POST — SSE stream (debug + token + done events)
│   │   └── models/route.ts       # GET — proxy to Ollama /api/tags
│   ├── globals.css               # Tailwind theme
│   ├── layout.tsx                # Root layout
│   └── page.tsx                  # Chat UI with debug panels
└── lib/
    ├── tools.ts                  # 7 tool definitions with Zod schemas
    ├── ollama.ts                 # Thin Ollama REST client (no simulation)
    └── pipeline.ts               # 4-step state machine (few-shot + keyword fallback)

scripts/
└── auto.py                       # Standalone Python MCP client (~600 lines)
```

### Key Files

#### `src/lib/tools.ts` — Tool Definitions

7 tools following the MCP pattern (name + description + Zod parameter schema + executor). Each tool's input is validated with Zod before execution. All tools return `{ ok: boolean, data: unknown, error?: string }`.

#### `src/lib/pipeline.ts` — The Pipeline

`runPipeline(baseUrl, model, message)` — async generator yielding debug/token/done events.

Key SLM optimizations:
- **Few-shot routing prompt** with 8 examples teaching the model the exact output format
- **Keyword fallback** — if the model fails to route, a keyword→tool map catches it deterministically
- **3-attempt JSON extraction** — standard → correction → minimal direct instruction
- **4-strategy JSON parser** — direct parse → code block extraction → brace matching → KV regex reconstruction
- **Result truncation** — tool results capped at 3000 chars to preserve context for synthesis
- **Temperature 0.0** for routing and extraction (deterministic classification)

#### `scripts/auto.py` — Python MCP Client

| Class | Purpose |
|-------|---------|
| `SchemaStripper` | `strip_mcp_schema()` — removes descriptions, optional fields, metadata from MCP JSON schemas |
| `OllamaEngine` | Async streaming to Ollama API with in-stream tool-call detection on `}` characters |
| `DefensiveJSONParser` | `parse_tool_call()` — 4-strategy extraction from noisy SLM output |
| `SafetyGate` | `intercept()` — renders proposal, blocks for `[A]pprove / [D]eny / [M]odify` |
| `TokenTruncator` | `truncate_tool_response()` — caps at 2000 chars with mandatory truncation notice |
| `MCPBridge` | Connects to MCP servers via `stdio`, fetches and strips tool schemas |
| `AutoAgent` | REPL orchestrator with telemetry bar and max 5 tool-call loops |

---

## Debugging

### Server-side (terminal)

The pipeline logs every step to stdout:

```
========================================
[PIPELINE] START { model: "qwen2.5-coder:1.5b", message: "What's the weather in Tokyo?" }
========================================

[PIPELINE] ── Step 1: ROUTING ──
[PIPELINE]   raw output: "TOOL: get_weather"
[PIPELINE]   took: 245 ms
[PIPELINE]   → TOOL: get_weather

[PIPELINE] ── Step 2: EXTRACTION ──
[PIPELINE]   parsed args: {"location":"Tokyo"}
[PIPELINE]   took: 312 ms (1 attempt(s))

[PIPELINE] ── Step 3: EXECUTION ──
[PIPELINE]   result (truncated): {"location":"Tokyo","temperature_C":"28",...}
[PIPELINE]   took: 1200 ms

[PIPELINE] ── Step 4: SYNTHESIS ──
[PIPELINE]   response: The current weather in Tokyo is **28°C**...
[PIPELINE]   took: 1234 ms

========================================
[PIPELINE] COMPLETE { tool: "get_weather", totalMs: 2991 }
========================================
```

### Client-side (browser)

Click **"Pipeline Debug"** on any assistant response. Each step is a colored card:

| Color | Step |
|-------|------|
| Amber | Routing |
| Blue | Extraction |
| Green | Execution |
| Violet | Synthesis |

Expand any card to see: system prompt, user prompt, raw LLM output, and parsed result.

---

## API Reference

### POST /api/chat

```json
// Request
{ "baseUrl": "http://localhost:11434", "model": "qwen2.5-coder:1.5b", "message": "What's the weather in Tokyo?" }

// SSE events streamed back:
event: debug
data: {"step":"routing","rawOutput":"TOOL: get_weather","parsed":{"decision":"TOOL: get_weather"},"durationMs":245}

event: debug
data: {"step":"extraction","rawOutput":"{\"location\":\"Tokyo\"}","parsed":{"location":"Tokyo"},"durationMs":312}

event: debug
data: {"step":"execution","rawOutput":"{\"ok\":true,...}","parsed":{...},"durationMs":1200}

event: token
data: {"content":"The current weather in Tokyo is "}

event: done
data: {"response":"...","toolUsed":"get_weather","toolArgs":{"location":"Tokyo"},"toolResult":{...},"debugLog":[...]}
```

### GET /api/models?baseUrl=http://localhost:11434

```json
{
  "ok": true,
  "healthy": true,
  "models": [
    { "name": "qwen2.5-coder:1.5b", "size": "1.0B" },
    { "name": "qwen2.5-coder:7b", "size": "4.7B" }
  ],
  "toolNames": ["web_search", "fetch_url", "get_weather", "execute_code", "calculate_math", "read_file", "list_directory"]
}
```

Returns `502` if Ollama is unreachable.

---

## Adding Tools

### Web UI (TypeScript)

Edit `src/lib/tools.ts`:

```typescript
import { z } from "zod";

const MyArgs = z.object({
  query: z.string().min(1).describe("Description the LLM sees"),
});

const myTool: ToolDef = {
  name: "my_tool",
  description: "One-line description for routing",
  parameters: MyArgs,
  execute: async (args) => {
    const { query } = MyArgs.parse(args);
    return { ok: true, data: { result: "..." } };
  },
};

// Add to the tools registry
export const tools: Record<string, ToolDef> = {
  // ... existing tools
  my_tool: myTool,
};
```

The routing manifest and pipeline pick it up automatically. No other files need to change.

### Python `auto` (via MCP)

Connect any standard MCP server:

```bash
python scripts/auto.py --mcp "python /path/to/your/mcp_server.py"
```

The client fetches `tools/list`, strips the schemas automatically, and presents them to the model in minimal form.

---

## Security

- **URL validation** — `baseUrl` must start with `http://` or `https://`
- **Input validation** — All tool inputs validated with Zod schemas before execution
- **Arg normalization** — `normalizeArgs()` unwraps nested `{"parameters":{...}}` wrappers that SLMs frequently produce, so Zod always receives the correct flat shape
- **Path traversal blocking** — `read_file` and `list_directory` resolve paths and reject traversal attempts; binary file extensions are blocked
- **Code execution sandboxing** — 15s timeout, 1MB output cap, subprocess isolation
- **Math expression sanitization** — Rejects non-math characters; runs in `"use strict"` mode
- **Web fetch validation** — Only `http://` and `https://` URLs allowed; 5s timeout
- **Weather guard** — Rejects non-city strings like "today" or "now" before hitting the API
- **Error boundary** — Tool failures are passed as structured error messages into synthesis (not null), so the model explains the issue to the user
- **5s network timeouts** — All external fetch calls (search, URL, weather) use `AbortSignal.timeout(5000)` to prevent pipeline stalls
- **HITL safety gate** (Python `auto`) — No tool executes without explicit human approval

---

## Troubleshooting

### "Connection error" or red status

```bash
curl http://localhost:11434/api/tags   # Is Ollama running?
ollama list                            # Any models pulled?
```

### "No models found"

```bash
ollama pull qwen2.5-coder:1.5b
```

### "Extraction Failed" in debug panel

The LLM produced invalid JSON after 3 attempts. Try:
- A larger model (`qwen2.5-coder:7b` instead of `1.5b`)
- A more explicit query ("Calculate the value of 2^10" vs "2^10")
- Expand the debug panel to see the raw LLM output

### Keyword fallback triggered

If you see `keyword fallback: <tool>` in the console, the model failed to output a valid route and the system fell back to keyword matching. This is by design — it's the safety net for models under 3B.

### Ollama is slow

```bash
ollama ps              # Check GPU/VRAM usage
ollama pull deepseek-r1:1.5b   # Try a smaller model
```

---

## Scripts

```bash
npm run dev       # Next.js dev server on port 3000
npm run build     # Production build
npm run start     # Run production build
npm run lint      # ESLint

python scripts/auto.py              # Python MCP client
python scripts/auto.py -m <model>   # With specific model
```

---

## Design Decisions

**Why Tool-RAG instead of function calling?** Standard function calling requires the model to natively output structured JSON, which 3B models struggle with. Tool-RAG separates concerns: routing is classification, extraction is single-schema JSON generation, synthesis is free-form. Each step fits a small model's capability envelope.

**Why JIT schema injection?** With 7+ tools, a system prompt with all schemas exceeds 500 tokens. For a 1.5B model with 4K–8K context, that degrades output quality. The model only ever sees one schema at a time.

**Why keyword fallback?** Models under 3B frequently fail routing even with few-shot examples. The keyword map is a deterministic safety net that catches ~80% of routing failures without any LLM call.

**Why the "proposal mindset" in `auto`?** Telling the model it's making a *proposal* (not executing) prevents SLMs from hallucinating tool outcomes before they actually run. This maps directly to findings in arXiv 2509.18970.

**Why no simulation?** This is a debugging tool. You need to see what the actual LLM does, not what a mock pretends it does. If Ollama isn't there, the error tells you that.

**Why `normalizeArgs()`?** SLMs under 8B mirror the structure they see. If the schema shows `{"tool":"x","parameters":{...}}`, the model outputs exactly that instead of flat `{"query":"..."}`. The schema was fixed to emit flat fields, and `normalizeArgs()` catches any residual wrapping as defense-in-depth. This was the #1 execution bug — Zod rejected wrapped args silently, returning `null`.