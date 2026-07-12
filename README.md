# Agent Pipeline — Tool-RAG for Small Language Models

An AI Agent MVP built on a **4-step Tool-RAG state machine** architecture designed to make **small language models** (3B-7B parameters) act as capable tool-using agents. Features a real-time pipeline visibility UI inspired by OpenWebUI, SSE streaming, hallucination-corrected extraction, and an intelligent simulation mode that works **without any LLM backend**.

## Architecture Overview

```
User Message
     │
     ▼
┌─────────┐    ┌────────────┐    ┌──────────┐    ┌────────────┐
│  ROUTE  │───▶│  EXTRACT   │───▶│  EXECUTE  │───▶│ SYNTHESIZE │
│         │    │  (JIT      │    │  (MCP     │    │  (human-   │
│ Classify│    │   schema   │    │   tool    │    │   readable  │
│ intent  │    │   inject)  │    │   call)   │    │   response) │
└─────────┘    └────────────┘    └──────────┘    └────────────┘
  ~50 tokens     ~80 tokens        <1ms          ~100 tokens
```

Instead of stuffing every tool schema into a single bloated system prompt, the pipeline uses **Just-In-Time schema injection** — the routing step sees only tool names, and the extraction step receives **one** tool schema at a time. This keeps each LLM call under ~100 tokens, which is critical for small models like Qwen-3B-Instruct where context degradation is the primary failure mode.

### The 4 Steps

| Step | Purpose | LLM Call | Typical Tokens |
|------|---------|----------|----------------|
| **Route** | Classify user intent → select tool or answer directly | Yes | ~50 |
| **Extract** | Inject selected tool's schema, extract JSON arguments | Yes | ~80 |
| **Execute** | Run the tool via MCP server, get structured result | No | 0 |
| **Synthesize** | Convert tool output into a human-readable response | Yes (streamed) | ~100 |

If the model outputs invalid JSON during extraction, a **hallucination fallback** retries once with a correction prompt before giving up.

## Features

- **Tool-RAG Pipeline** — 4-step state machine with JIT schema injection for SLM-optimized inference
- **Real-Time Pipeline Badges** — Color-coded step indicators with per-stage timing and tooltips
- **SSE Streaming** — Pipeline steps and synthesis tokens streamed in real-time (`event: step` / `event: token` / `event: done`)
- **Runtime Model Picker** — Switch models mid-chat from the header dropdown (works with Ollama or simulation presets)
- **Simulation Mode** — Auto-detects Ollama availability, falls back to intelligent rule-based simulation — no LLM required
- **Hallucination Correction** — JSON extraction retries once with a correction prompt before failing
- **3 MCP Tools** — `get_weather`, `search_knowledge_base`, `calculate_math` with Zod validation
- **OpenWebUI-Inspired UI** — Dark/light mode, slide-out settings panel, expandable tool call cards, quick prompts
- **Tool Call Inspection** — Expand any assistant message to see the exact tool arguments and JSON result

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16 (App Router, standalone output) |
| Language | TypeScript 5 |
| Styling | Tailwind CSS 4 + shadcn/ui + Framer Motion |
| Schema Validation | Zod 4 |
| LLM Backend | Ollama REST API (optional — simulation fallback) |
| Streaming | Server-Sent Events (SSE) |
| Runtime | Bun / Node.js |

## Prerequisites

- **Bun** (recommended) or Node.js 18+
- **Ollama** (optional — the app runs in simulation mode without it)

### With Ollama (Live LLM)

Install [Ollama](https://ollama.com) and pull a model:

```bash
# Install Ollama (macOS / Linux)
curl -fsSL https://ollama.com/install.sh | sh

# Pull the default model (Qwen 2.5 3B — ~2GB)
ollama pull qwen2.5:3b

# Optionally pull additional models for the picker
ollama pull qwen2.5:7b
ollama pull deepseek-r1:1.5b
ollama pull llama3.2:3b

# Start Ollama (it runs as a background service)
ollama serve
```

Ollama listens on `http://localhost:11434` by default.

### Without Ollama (Simulation Mode)

No setup needed. The app auto-detects that Ollama is unreachable and switches to an intelligent simulation mode that uses keyword matching and rule-based responses. All pipeline steps still execute and display — you just won't need a GPU or any model downloaded.

## Quick Start

```bash
# 1. Clone the repo (or copy the project files)
cd agent-pipeline

# 2. Install dependencies
bun install

# 3. Start the dev server
bun run dev
```

Open **http://localhost:3000** in your browser. That's it.

The app will:
1. Check if Ollama is running at `http://localhost:11434`
2. If yes → use live LLM inference
3. If no → automatically enter simulation mode (indicated by a "Simulation Mode" badge)

## Step-by-Step Setup Guide

### Step 1: Install Dependencies

```bash
bun install
```

This installs Next.js 16, React 19, Tailwind CSS 4, shadcn/ui components, Zod, Framer Motion, and all other dependencies listed in `package.json`.

### Step 2: Configure Environment (Optional)

Create a `.env.local` file in the project root to customize the LLM backend:

```env
# Ollama connection
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen2.5:3b
```

Both values have sensible defaults (`http://localhost:11434` and `qwen2.5:3b`), so this file is optional unless your Ollama runs on a different host/port or you want a different default model.

### Step 3: Run in Development Mode

```bash
bun run dev
```

This starts the Next.js dev server on port 3000 with hot-reload. Logs are tee'd to `dev.log`.

### Step 4: Open the App

Navigate to **http://localhost:3000**. You'll see:

- **Header** — App title, model picker dropdown, and settings gear icon
- **Empty State** — A visual pipeline diagram with quick-prompt suggestions
- **Chat Input** — Textarea with send button at the bottom

### Step 5: Try Some Queries

Type any of these to see the pipeline in action:

| Query | Tool Triggered | What Happens |
|-------|---------------|--------------|
| "What's the weather in Tokyo?" | `get_weather` | Route → Extract → Execute → Synthesize |
| "Calculate 2^10 + sqrt(144)" | `calculate_math` | Route → Extract → Execute → Synthesize |
| "Search for Tool-RAG architecture" | `search_knowledge_base` | Route → Extract → Execute → Synthesize |
| "Hello" or "Thanks!" | *(none)* | Direct answer (skips extraction/execution) |

Each response shows **pipeline badges** — colored pills indicating each stage with timing:
```
🤔 Routing 250ms  →  🛠️ Extracting 349ms  →  ⚙️ Executing 1ms  →  ✨ Synthesizing 1.2s  →  ✅ Done 1.8s
```

### Step 6: Switch Models Mid-Chat

Click the **model name** in the header to open the model picker. Select any available model (from Ollama if connected, or from the simulation presets). Your next message will use the new model.

### Step 7: Explore Settings

Click the **gear icon** to open the settings panel with four sections:
- **Architecture** — Explains the 4-step pipeline
- **Model** — Current model and Ollama status
- **Tools** — Lists all registered MCP tools
- **How It Works** — End-to-end walkthrough

## Project Structure

```
src/
├── app/
│   ├── api/
│   │   ├── chat/
│   │   │   └── route.ts          # SSE streaming endpoint (POST + GET status)
│   │   └── route.ts              # Root API route
│   ├── globals.css               # Tailwind + custom animations + theme variables
│   ├── layout.tsx                # Root layout with Geist font + metadata
│   └── page.tsx                  # Main chat UI (OpenWebUI-inspired)
│
├── lib/
│   ├── agent-pipeline.ts         # 4-step state machine (runPipeline + runPipelineStreaming)
│   ├── llm-client.ts             # Ollama REST client + simulation mode + model registry
│   ├── mcp-server.ts             # Tool definitions, Zod schemas, tool registry, executors
│   ├── db.ts                     # Database utilities (Prisma)
│   └── utils.ts                  # General utilities (cn helper)
│
├── components/ui/                # shadcn/ui components (Button, Badge, Tooltip, etc.)
└── hooks/                        # React hooks (toast, mobile detection)
```

### Key Files Explained

#### `src/lib/mcp-server.ts` — MCP Tool Definitions

Defines three tools using Zod schemas:

| Tool | Input | Output | Description |
|------|-------|--------|-------------|
| `get_weather` | `{ location: string }` | Temperature, humidity, condition, wind | Simulated weather data for 6 cities, random for unknown cities |
| `search_knowledge_base` | `{ query: string }` | Ranked KB excerpts | Keyword-scored search over 6 articles about agent architecture |
| `calculate_math` | `{ expression: string }` | Numeric result | Safely evaluates math expressions (supports `sqrt`, `sin`, `cos`, `^`, etc.) |

Exports:
- `getRoutingManifest()` — Compact list of tool names + 1-line descriptions (for routing)
- `getToolSchemaAsJson(name)` — Full schema for one tool (for JIT injection in extraction)
- `executeTool(name, args)` — Validate args with Zod, then run the executor

#### `src/lib/llm-client.ts` — Ollama Interface

Thin wrapper around the Ollama REST API with automatic simulation fallback.

- `callLLM(prompt, system, config)` — Non-streaming chat completion
- `streamLLM(prompt, system, config)` — Streaming async generator yielding tokens
- `listModels(config)` — List models from Ollama (or return presets in simulation mode)
- `checkOllamaAvailable()` — 3-second health check
- `configWithModel(model)` — Build config override for a specific model

Simulation mode uses intelligent keyword matching to produce plausible responses for each pipeline stage (routing classification, JSON extraction, and synthesis).

#### `src/lib/agent-pipeline.ts` — The Pipeline

Core 4-step state machine. Two entry points:

- `runPipeline(message, model?)` — Batch mode, returns `PipelineResult`
- `runPipelineStreaming(message, model?)` — Streaming mode, yields `{ type: "step" | "token" | "done" }`

Each system prompt is kept under 100 tokens. The extraction step uses a template with `{{SCHEMA}}` placeholder for JIT injection. On JSON parse failure, the `EXTRACTION_CORRECTION` template includes `{{PREVIOUS}}` (the broken output) for a single retry.

#### `src/app/api/chat/route.ts` — SSE Endpoint

- **POST /api/chat** — Accepts `{ message: string, model?: string }`, streams pipeline events as SSE
- **GET /api/chat** — Returns server status: Ollama availability, current model, available models, registered tools, architecture name

SSE event types:
```
event: step   → { stage, label, icon, detail, timestamp, durationMs }
event: token  → { content }
event: done   → { response, toolUsed, toolArgs, toolResult, steps, error, model }
event: error  → { error }
```

#### `src/app/page.tsx` — Chat UI

Single-page chat interface with:

- **ModelPicker** — Dropdown in the header for switching models (fetches list from `/api/chat`)
- **PipelineSteps** — Colored badges showing each pipeline stage with timing and hover tooltips
- **ToolCallCard** — Expandable panel showing tool name, arguments, and JSON result
- **SettingsPanel** — Slide-out drawer with Architecture/Model/Tools/How It Works tabs
- **Quick Prompts** — Clickable suggestion chips on empty state
- **Empty State** — Pipeline diagram visualization when no messages exist

## Available Scripts

```bash
bun run dev       # Start dev server on port 3000 (with hot-reload)
bun run build     # Production build (standalone output)
bun run start     # Run production build
bun run lint      # Run ESLint
```

## API Reference

### POST /api/chat

Stream a chat message through the agent pipeline.

**Request:**
```json
{
  "message": "What's the weather in Tokyo?",
  "model": "qwen2.5:3b"
}
```

`model` is optional — defaults to `OLLAMA_MODEL` env var or `qwen2.5:3b`.

**Response:** Server-Sent Events stream.

```http
HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-cache, no-transform
Connection: keep-alive

event: step
data: {"stage":"routing","label":"Routing","icon":"🤔","detail":"→ TOOL: get_weather","timestamp":1720000000,"durationMs":250}

event: step
data: {"stage":"extracting","label":"Extracting Parameters","icon":"🛠️","detail":"Extracted: {\"location\":\"Tokyo\"}","timestamp":1720000250,"durationMs":349}

event: step
data: {"stage":"executing","label":"Executing Tool","icon":"⚙️","detail":"Done in 1ms","timestamp":1720000599,"durationMs":1}

event: step
data: {"stage":"synthesizing","label":"Synthesizing","icon":"✨","detail":"Generating response...","timestamp":1720000600}

event: token
data: {"content":"Here's "}

event: token
data: {"content":"the current "}

event: done
data: {"response":"Here's the current weather for Tokyo...","toolUsed":"get_weather","toolArgs":{"location":"Tokyo"},"toolResult":{...},"steps":[...],"model":"qwen2.5:3b"}
```

### GET /api/chat

Get server status and available models.

**Response:**
```json
{
  "status": "ok",
  "ollamaAvailable": true,
  "simulationMode": false,
  "currentModel": "qwen2.5:3b",
  "models": [
    { "id": "qwen2.5:3b", "name": "qwen2.5:3b", "size": "2.0B", "tag": null }
  ],
  "tools": ["get_weather", "search_knowledge_base", "calculate_math"],
  "architecture": "Tool-RAG 4-Step Pipeline"
}
```

## Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama API endpoint |
| `OLLAMA_MODEL` | `qwen2.5:3b` | Default model for pipeline calls |

### LLM Config (in code)

The `LLMConfig` interface in `src/lib/llm-client.ts`:

```typescript
interface LLMConfig {
  baseUrl: string;     // Ollama endpoint
  model: string;       // Model name (e.g. "qwen2.5:3b")
  temperature: number; // Default: 0.1 (low for structured output)
  timeoutMs: number;   // Default: 30000 (30s)
}
```

Non-streaming calls use `num_predict: 256` (routing/extraction need short outputs). Streaming synthesis uses `num_predict: 512`.

## Adding Custom Tools

To add a new MCP tool, edit `src/lib/mcp-server.ts`:

```typescript
// 1. Define a Zod schema
const myToolSchema = z.object({
  param1: z.string().min(1).describe("Description for the LLM"),
});

// 2. Create a ToolDefinition
const myTool: ToolDefinition = {
  name: "my_tool",
  description: "One-line description for routing.",
  detailedDescription: "Longer description for extraction.",
  inputSchema: myToolSchema,
  executor: async (args) => {
    const parsed = myToolSchema.parse(args);
    // ... your logic
    return {
      success: true,
      data: { result: "..." },
      durationMs: Date.now() - start,
    };
  },
};

// 3. Register it
export const toolRegistry: Record<string, ToolDefinition> = {
  // ... existing tools
  my_tool: myTool,
};
```

The routing manifest and pipeline will automatically pick up the new tool. No other files need to change.

## Troubleshooting

### "Simulation Mode" badge appears

This means Ollama is not reachable. Check:
1. Is Ollama running? → `curl http://localhost:11434/api/tags`
2. Is it on a different port? → Set `OLLAMA_BASE_URL` in `.env.local`
3. If you don't want Ollama, simulation mode is fully functional for demo purposes

### Pipeline returns "Extraction Failed"

The LLM produced invalid JSON that couldn't be parsed even after the correction retry. This is more common with very small models. Options:
- Use a larger model (e.g., `qwen2.5:7b` instead of `qwen2.5:3b`)
- Lower the `temperature` further (already at 0.1 by default)
- Rephrase your query to be more explicit

### Ollama is slow

Small models like `qwen2.5:3b` run fast on most hardware. If it's slow:
- Check GPU is being used: `ollama ps` should show your model with GPU memory allocated
- Try a smaller model: `deepseek-r1:1.5b` or `gemma2:2b`
- Use simulation mode for development/testing

### Port 3000 is in use

```bash
# Use a different port
bun run dev -- -p 3001
```

Or kill the process on port 3000:
```bash
lsof -ti:3000 | xargs kill
```

## Production Build

```bash
bun run build
bun run start
```

The `next.config.ts` sets `output: "standalone"`, so the build produces a self-contained server in `.next/standalone/`. The `build` script copies `public/` and `.next/static/` into the standalone directory automatically.

## Design Decisions

### Why Tool-RAG instead of function calling?

Standard function calling (OpenAI-style) requires the model to output structured JSON natively, which 3B-scale models struggle with. Tool-RAG separates the concerns: routing is a simple classification task, extraction is a single-schema JSON generation task, and synthesis is a free-form generation task. Each step is within the capability envelope of a 3B model.

### Why not put all schemas in the system prompt?

With 3+ tools, a full system prompt with all JSON schemas exceeds 500 tokens. For a 3B model with 4K-8K context, this consumes a significant portion of the window and degrades output quality. JIT injection means the model only ever sees one schema at a time.

### Why simulation mode?

Not everyone has a GPU or wants to set up Ollama just to try the app. The simulation mode demonstrates the full pipeline flow — routing, extraction, execution, synthesis — with intelligent keyword-based responses. It's also useful for UI development and testing.

## License

Private — all rights reserved.