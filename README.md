# SLM Agent Pipeline — Local Tool-RAG Prototype

A debug-friendly 4-step Tool-RAG agent pipeline for **local small language models** via Ollama. No simulation, no fluff — just real LLM calls with full pipeline visibility so you can see exactly what's happening at each step.

## Architecture

```
User Message
     │
     ▼
┌─────────┐    ┌────────────┐    ┌──────────┐    ┌────────────┐
│  ROUTE  │───▶│  EXTRACT   │───▶│  EXECUTE  │───▶│ SYNTHESIZE │
│         │    │  (JIT      │    │  (tool    │    │  (human-   │
│ Classify│    │   schema   │    │   call)   │    │   readable  │
│ intent  │    │   inject)  │    │           │    │   response) │
└─────────┘    └────────────┘    └──────────┘    └────────────┘
  ~50 tokens     ~80 tokens        <1ms          ~100 tokens
```

**Just-In-Time schema injection** — the routing step sees only tool names (not full schemas), and the extraction step receives **one** tool schema at a time. This keeps each LLM call under ~100 tokens, which is critical for small models (3B-7B) where context degradation is the primary failure mode.

| Step | Purpose | LLM Call | Tokens |
|------|---------|----------|--------|
| **Route** | Classify intent → `TOOL:<name>` or `DIRECT_ANSWER` | Yes | ~50 |
| **Extract** | Inject selected tool's schema → JSON arguments | Yes | ~80 |
| **Execute** | Run tool → structured result | No | 0 |
| **Synthesize** | Tool output → human-readable response (streamed) | Yes | ~100 |

If JSON extraction fails, a **hallucination fallback** retries once with a correction prompt containing the broken output.

## Prerequisites

- **Bun** (recommended) or Node.js 18+
- **Ollama** — [install](https://ollama.com) and pull at least one model

```bash
# Install Ollama (macOS / Linux)
curl -fsSL https://ollama.com/install.sh | sh

# Pull a model (~2GB)
ollama pull qwen2.5:3b

# Ollama runs as a background service on port 11434
ollama serve
```

## Quick Start

```bash
# 1. Install dependencies
bun install

# 2. Start the dev server
bun run dev
```

Open **http://localhost:3000**. You'll see:

1. **Ollama URL field** — pre-filled with `http://localhost:11434`
2. **Connect button** — click it to detect models
3. **Model dropdown** — pick a model from what Ollama has loaded
4. **Chat input** — type a message and hit Enter

If Ollama isn't running, you'll see a clear red error — no fake simulation.

## Project Structure

```
src/
├── app/
│   ├── api/
│   │   ├── chat/route.ts       # POST — SSE stream (debug + token + done events)
│   │   └── models/route.ts     # GET — proxy to Ollama /api/tags
│   ├── globals.css             # Tailwind theme
│   ├── layout.tsx              # Root layout
│   └── page.tsx                # Chat UI with debug panels
│
└── lib/
    ├── tools.ts                # Tool definitions, Zod schemas, registry
    ├── ollama.ts               # Thin Ollama REST client (no simulation)
    ├── pipeline.ts             # 4-step state machine with console.log debug
    ├── db.ts                   # Prisma (unused in prototype)
    └── utils.ts                # cn() helper
```

### Key Files

#### `src/lib/tools.ts` — Tool Definitions (MCP-style)

Three tools following the MCP pattern (name + description + parameter schema + executor):

| Tool | Input | Output |
|------|-------|--------|
| `get_weather` | `{ location: string }` | Temperature, humidity, condition, wind |
| `search_knowledge_base` | `{ query: string }` | Ranked KB excerpts |
| `calculate_math` | `{ expression: string }` | Numeric result |

Each tool's input is validated with Zod before execution.

#### `src/lib/ollama.ts` — Ollama Client

Thin wrapper, no fallback, no simulation:

- `checkHealth(baseUrl)` — 3s timeout health check
- `listModels(baseUrl)` — Fetch models from `/api/tags`
- `chat(baseUrl, model, system, user, opts?)` — Non-streaming completion
- `chatStream(baseUrl, model, system, user, opts?)` — Streaming async generator

#### `src/lib/pipeline.ts` — The Pipeline

`runPipeline(baseUrl, model, message)` — async generator that yields:

```
{ type: "debug" }  → raw system prompt, user prompt, LLM output, parsed result, timing
{ type: "token" }  → streaming synthesis text
{ type: "done" }   → final response + full debug log
```

Every step logs to the server console with `[PIPELINE]` prefix showing exact prompts and outputs. This is the core debug surface — open your terminal and watch the pipeline execute step by step.

#### `src/app/page.tsx` — Chat UI

Lean, functional, debug-first:

- **Connection bar** — Ollama URL input, Connect button, model dropdown, tool list
- **Chat messages** — user bubbles + assistant responses rendered as markdown
- **Pipeline Debug panel** — click to expand on any assistant response; shows each step's raw LLM I/O in collapsible cards (system prompt, user prompt, raw output, parsed result)
- **Quick prompts** — clickable chips on empty state to try example queries

## Debugging

### Server-side (terminal)

The pipeline logs every step to stdout:

```
========================================
[PIPELINE] START { model: "qwen2.5:3b", message: "What's the weather in Tokyo?" }
========================================

[PIPELINE] ── Step 1: ROUTING ──
[PIPELINE]   system: You are a classifier...
[PIPELINE]   user: What's the weather in Tokyo?
[PIPELINE]   raw output: "TOOL: get_weather"
[PIPELINE]   took: 245 ms
[PIPELINE]   → TOOL: get_weather

[PIPELINE] ── Step 2: EXTRACTION ──
[PIPELINE]   system: Extract JSON arguments for a tool call...
[PIPELINE]   raw output: '{"location": "Tokyo"}'
[PIPELINE]   parsed args: {"location":"Tokyo"}
[PIPELINE]   took: 312 ms (1 attempt(s))

[PIPELINE] ── Step 3: EXECUTION ──
[PIPELINE]   tool: get_weather
[PIPELINE]   args: {"location":"Tokyo"}
[PIPELINE]   result: {"ok":true,"data":{"location":"Tokyo","temperature":"28°C",...}}
[PIPELINE]   took: 1 ms

[PIPELINE] ── Step 4: SYNTHESIS ──
[PIPELINE]   response: Here's the current weather for **Tokyo**:...
[PIPELINE]   took: 1234 ms

========================================
[PIPELINE] COMPLETE { tool: "get_weather", totalMs: 1792 }
========================================
```

### Client-side (browser)

Click **"Pipeline Debug"** on any assistant response. Each step is a colored card you can expand to see:

- **System Prompt** — exact text sent to the LLM
- **User Prompt** — exact text sent to the LLM
- **Raw LLM Output** — verbatim model response
- **Parsed** — the parsed/validated result (green background)

Color coding: amber = routing, blue = extraction, green = execution, violet = synthesis. Errors show in red.

## API Reference

### POST /api/chat

```json
// Request
{ "baseUrl": "http://localhost:11434", "model": "qwen2.5:3b", "message": "What's the weather in Tokyo?" }

// SSE events streamed back:
event: debug
data: {"step":"routing","systemPrompt":"...","userPrompt":"...","rawOutput":"TOOL: get_weather","durationMs":245}

event: debug
data: {"step":"extraction","systemPrompt":"...","rawOutput":"{\"location\":\"Tokyo\"}","parsed":{"location":"Tokyo"},"durationMs":312}

event: debug
data: {"step":"execution","userPrompt":"get_weather({\"location\":\"Tokyo\"})","rawOutput":"{\"ok\":true,...}","durationMs":1}

event: token
data: {"content":"Here's "}

event: token
data: {"content":"the current "}

event: done
data: {"response":"Here's the current weather...","toolUsed":"get_weather","toolArgs":{"location":"Tokyo"},"toolResult":{...},"debugLog":[...]}
```

### GET /api/models?baseUrl=http://localhost:11434

```json
{
  "ok": true,
  "healthy": true,
  "models": [
    { "name": "qwen2.5:3b", "size": "2.0B" },
    { "name": "qwen2.5:7b", "size": "4.7B" }
  ],
  "toolNames": ["get_weather", "search_knowledge_base", "calculate_math"]
}
```

Returns `502` with an error message if Ollama is unreachable.

## Adding Tools

Edit `src/lib/tools.ts`:

```typescript
import { z } from "zod";

// 1. Define the schema
const MyArgs = z.object({
  query: z.string().min(1).describe("Description the LLM sees"),
});

// 2. Create the tool
const myTool: ToolDef = {
  name: "my_tool",
  description: "One-line description for routing",
  parameters: MyArgs,
  execute: async (args) => {
    const { query } = MyArgs.parse(args);
    // your logic here
    return { ok: true, data: { result: "..." } };
  },
};

// 3. Register it in the tools object
export const tools: Record<string, ToolDef> = {
  get_weather: weatherTool,
  search_knowledge_base: searchTool,
  calculate_math: mathTool,
  my_tool: myTool,  // add here
};
```

The routing manifest and pipeline pick it up automatically. No other files need to change.

## Security

- **URL validation** — `baseUrl` must start with `http://` or `https://` (server-side check in both API routes)
- **Input validation** — All tool inputs validated with Zod schemas before execution
- **Math sandboxing** — Expression sanitization rejects non-math characters; runs in `"use strict"` mode
- **Timeouts** — Ollama calls have 5-30s timeouts via `AbortSignal.timeout()`
- **No eval on user input** — Math expressions come from LLM-extracted JSON, not raw user input

## Troubleshooting

### "Connection error" or red status

Ollama isn't reachable. Check:
```bash
# Is Ollama running?
curl http://localhost:11434/api/tags

# Any models pulled?
ollama list

# Different port? Enter it in the URL field
```

### "No models found"

Ollama is running but has no models. Pull one:
```bash
ollama pull qwen2.5:3b
```

### "Extraction Failed" in debug panel

The LLM produced invalid JSON even after the correction retry. Try:
- A larger model (`qwen2.5:7b` instead of `qwen2.5:3b`)
- A more explicit query ("Calculate the value of 2^10" vs "2^10")
- Expand the debug panel to see the raw LLM output and understand what it generated wrong

### Ollama is slow

```bash
# Check GPU usage
ollama ps

# Try a smaller model
ollama pull deepseek-r1:1.5b
```

## Scripts

```bash
bun run dev       # Dev server on port 3000
bun run build     # Production build (standalone output)
bun run start     # Run production build
bun run lint      # ESLint
```

## Design Decisions

**Why Tool-RAG instead of function calling?** Standard function calling requires the model to natively output structured JSON, which 3B models struggle with. Tool-RAG separates concerns: routing is classification, extraction is single-schema JSON generation, synthesis is free-form. Each step fits a 3B model's capability envelope.

**Why JIT schema injection?** With 3+ tools, a system prompt with all schemas exceeds 500 tokens. For a 3B model with 4K-8K context, that degrades output quality. The model only ever sees one schema at a time.

**Why no simulation?** This is a debugging tool. You need to see what the actual LLM does, not what a mock pretends it does. If Ollama isn't there, the error tells you that.