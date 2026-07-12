# auto — SLM Agent Pipeline with Plan-and-Execute

A research-grounded, debug-friendly **Tool-RAG agent** for local small language models. Two execution modes: a **single-tool 4-step pipeline** for quick queries, and a **multi-agent Plan-and-Execute system** for complex multi-step tasks. Includes a standalone **Python MCP client** with human-in-the-loop safety.

Built for 10–16 GB RAM systems running Ollama models from 1.5B to 8B parameters.

---

## Architecture

### Single-Tool Mode (Route → Extract → Execute → Synthesize)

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

### Plan-and-Execute Mode (for complex multi-step tasks)

```
User Message
     │
     ▼
┌──────────────┐     ┌──────────────────────────────────────┐
│   PLANNING   │────▶│  JSON Array: [{step, tool, intent}]  │
│  (1.5B model) │     └──────────────────┬───────────────────┘
└──────────────┘                        │
                                         ▼
                    ┌─────────────────────────────────────┐
                    │    SEQUENTIAL EXECUTION LOOP        │
                    │  ┌─────────┐  ┌─────────┐  ┌─────┐ │
                    │  │ Step 1  │─▶│ Step 2  │─▶│ ... │ │
                    │  │ tool +  │  │ tool +  │  │     │ │
                    │  │ intent  │  │ context │  │     │ │
                    │  └────┬────┘  └────┬────┘  └──┬──┘ │
                    │       │            │          │     │
                    │       ▼            ▼          ▼     │
                    │  [State Summary — max 300 chars]    │
                    │  (rolling compression per step)     │
                    └──────────────────┬──────────────────┘
                                       │
                                       ▼
                              ┌────────────────┐
                              │   SYNTHESIS    │
                              │ (final answer) │
                              └────────────────┘
```

**Key insight**: Each execution step receives only a compressed "State Summary" (max 300 chars) from the previous step, NOT the full raw output. This prevents context window overflow on 4096-token SLMs.

---

## SLM-Hardening Strategies

This pipeline is specifically designed to work reliably with 1.5B–3B parameter models, which have well-documented failure modes:

### Prompt Bleed Prevention

Small models copy schema examples verbatim instead of extracting user intent. All tool parameter descriptions use **abstract descriptions only** — no concrete examples that could leak into the model's output.

### Type Coercion at the Validation Layer

A 1.5B model cannot reliably distinguish between `45` and `"45"`. All numeric tool parameters use `z.coerce.number()` instead of `z.number()`, so string outputs from the LLM are automatically converted before validation.

### Anti-Hallucination Synthesis

The synthesis prompt enforces **factual grounding** and **zero inference** — the model is forbidden from calculating, adjusting, or questioning tool results. If the API says temperature is 26°C and feels like 22°C, the model must report exactly that without editorializing.

### Regex Translation Guidance

Small models cannot translate natural language into functional regex. The extraction prompt includes explicit bad/good examples:
- Bad: `"Search for API routes"` → `"API routes"`
- Good: `"Search for API routes"` → `"export async function (GET|POST|PUT|DELETE)"`

### Math Expression Whitelist

The `calculate_math` tool replaces function names (`sqrt`, `sin`, `cos`, `log`, etc.) with `Math.*` equivalents before validation, then uses a precise character whitelist that covers the post-replacement character set. This allows standard math functions while still blocking code injection.

---

## What's New (v3)

### 11 Real Tools (4 new retrieval tools for large datasets)

| Tool | Input | What It Does | Context Protection |
|------|-------|-------------|-------------------|
| `web_search` | `{ query }` | Real web search via DuckDuckGo | Top 8 results |
| `fetch_url` | `{ url }` | Fetches a web page, strips HTML | Truncated to 4000 chars |
| `get_weather` | `{ location }` | Real-time weather via wttr.in | Compact JSON |
| `execute_code` | `{ code, language? }` | Runs code in subprocess (15s timeout) | 3000 char output cap |
| `calculate_math` | `{ expression }` | Evaluates math expressions (sqrt, sin, cos, log, pi, e, ^) | Single number result |
| `read_file` | `{ path }` | Reads files from project directory | Truncated to 8000 chars |
| `list_directory` | `{ path? }` | Lists files/folders in a directory | Max 100 entries |
| **`search_codebase`** | `{ pattern, directory? }` | **Ripgrep search, top 15 results** | File + line + 120 char preview |
| **`read_file_chunk`** | `{ path, start_line, end_line }` | **Reads specific line range (max 100 lines)** | Refuses full file reads |
| **`query_pdf`** | `{ path, query }` | **PDF RAG: semantic search (top 3)** | 500-char chunks, keyword fallback |
| **`fetch_url_markdown`** | `{ url }` | **Clean markdown via Readability + Turndown** | Hard 3000 char truncation |

### Multi-Stage Repository Retrieval

- **`search_codebase`** wraps `ripgrep` CLI with globs to exclude `node_modules`, `.next`, `.git`, minified files. Returns file paths, line numbers, and 120-char content previews. Truncated to 15 results.
- **`read_file_chunk`** requires `start_line` and `end_line` arguments. It **refuses to read entire files** — the agent must specify a narrow line window (max 100 lines). Uses `z.coerce.number()` so the model can output `"45"` and it will be auto-converted to `45`.

### CPU-Bound PDF RAG

- **`query_pdf`** extracts text with `pdf-parse`, chunks it into 500-character segments with 50-character overlap at sentence/paragraph boundaries.
- Uses `@xenova/transformers` running `all-MiniLM-L6-v2` natively in Node.js (CPU only, ~80MB model).
- Computes cosine similarity between the query embedding and all chunk embeddings, returns the top 3 most relevant paragraphs.
- **Graceful degradation**: If the embedding model fails to load (OOM, no network for first download), falls back to keyword-frequency search automatically.

### Aggressive Markdown Web Extraction

- **`fetch_url_markdown`** uses `jsdom` + `@mozilla/readability` to strip all navbars, footers, scripts, ads, and CSS.
- Converts the clean DOM to Markdown via `turndown` with ATX headings and fenced code blocks.
- Hard-truncated to 3,000 characters before returning — this prevents HTML/CSS bloat from crashing the SLM context window.

### Plan-and-Execute Multi-Agent System

Inspired by **Plan-and-Solve Prompting** (Wang et al., 2023) and GLM multi-agent systems.

- **Phase 1 — Planning**: The model decomposes a complex request into a JSON array of micro-tasks (`[{step, tool, intent}]`). Validated with Zod. Max 8 steps, retry on parse failure.
- **Phase 2 — Sequential Execution**: For each step, the executor receives: the tool name, its JIT-injected schema, the step's intent, and a compressed summary of the previous step's result. Arguments are extracted, normalized, and executed. Fatal errors halt the loop.
- **Phase 3 — Synthesis**: All compressed step results are combined into a final streamed response with strict factual grounding.

**Context protection**: The rolling "State Summary" is capped at 300 chars per step. For array results, it shows the count + first item preview. This keeps the synthesis prompt under ~2000 tokens even after 6 execution steps.

Toggle between **Single Tool** and **Plan Mode** in the UI connection bar.

---

## Prerequisites

- **Node.js 18+** (or Bun) and **Python 3.11+**
- **Ollama** — [install](https://ollama.com) and pull at least one model
- **ripgrep** — `sudo apt install ripgrep` (already installed on most Linux systems)

```bash
# Install Ollama
curl -fsSL https://ollama.com/install.sh | sh

# Pull models (1.5B for speed, 3-8B for better accuracy)
ollama pull qwen2.5-coder:1.5b
ollama pull qwen2.5-coder:7b

# Ollama runs as a background service on port 11434
ollama serve
```

---

## Quick Start — Web UI

```bash
npm install
npm run dev
```

Open **http://localhost:3000**.

1. Enter your Ollama URL and click **Connect**
2. Pick a model from the dropdown
3. Toggle **Plan Mode** for multi-step tasks, or leave on **Single Tool** for quick queries
4. Type a message and hit Enter

### Quick prompts to try

**Single Tool mode:**
- "What's the weather in Tokyo?" → `get_weather`
- "Search the web for latest AI news" → `web_search`
- "Calculate 2^10 + sqrt(144)" → `calculate_math`
- "Search codebase for 'handleAuth'" → `search_codebase`
- "Read lines 45-80 of src/lib/tools.ts" → `read_file_chunk`
- "Get markdown from https://example.com" → `fetch_url_markdown`

**Plan Mode (multi-step):**
- "Find the authentication function and show me how it works"
- "Search the codebase for API routes and read the main handler"

---

## Quick Start — Python `auto`

```bash
pip install mcp httpx --break-system-packages
python scripts/auto.py                    # Auto-detect model
python scripts/auto.py -m qwen2.5-coder:1.5b  # Specific model
python scripts/auto.py --mcp "python /path/to/mcp_server.py"  # With MCP
```

---

## Project Structure

```
src/
├── app/
│   ├── api/
│   │   ├── chat/route.ts            # POST — SSE (single + plan mode)
│   │   └── models/route.ts          # GET — proxy to Ollama /api/tags
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx                      # Chat UI with debug panels + plan toggle
└── lib/
    ├── tools.ts                      # 11 tool definitions with Zod schemas
    ├── ollama.ts                     # Thin Ollama REST client
    ├── pipeline.ts                   # 4-step single-tool pipeline
    ├── prompts.ts                    # Planner/Executor/Synthesizer system prompts
    └── multi-agent-provider.ts       # Plan-and-Execute sequential loop

scripts/
└── auto.py                           # Standalone Python MCP client (~600 lines)
```

---

## API Reference

### POST /api/chat

```json
// Request (single-tool mode)
{ "baseUrl": "http://localhost:11434", "model": "qwen2.5-coder:1.5b", "message": "What's the weather?", "mode": "single" }

// Request (plan-and-execute mode)
{ "baseUrl": "http://localhost:11434", "model": "qwen2.5-coder:3b", "message": "Find auth code and explain it", "mode": "plan" }

// SSE events (single mode): debug, token, done
// SSE events (plan mode):   debug, plan, token, done
```

**Plan mode SSE additions:**
```
event: plan
data: [{"step":1,"tool":"search_codebase","intent":"Find auth code"},{"step":2,"tool":"read_file_chunk","intent":"Read lines 10-50"}]

event: done
data: {"response":"...","plan":[...],"steps":[...]}
```

### GET /api/models?baseUrl=http://localhost:11434

Returns 11 tool names, model list, and health status.

---

## Security

- **URL validation** — `baseUrl` must start with `http://` or `https://`
- **Zod validation + coercion** — All tool inputs validated with `z.coerce` for numeric fields to handle SLM string-to-number failures
- **`normalizeArgs()`** — Defense-in-depth unwrapping of nested `{"parameters":{...}}` wrappers
- **Path traversal blocking** — `read_file`, `read_file_chunk`, `list_directory`, `search_codebase`, `query_pdf`
- **Line range enforcement** — `read_file_chunk` caps at 100 lines, blocks binary extensions
- **Code execution sandboxing** — 15s timeout, 1MB buffer, subprocess isolation
- **Math expression sanitization** — Function-name replacement + precise character whitelist, `"use strict"` mode
- **Web fetch validation** — HTTP/HTTPS only, 5s timeout on all network calls
- **Weather guard** — Rejects non-city strings before hitting the API
- **Error boundary** — Tool failures passed as structured messages to synthesis (not null)
- **Content truncation** — All tool outputs truncated (3000-8000 chars) to protect SLM context windows
- **Plan validation** — Zod-validated plan array (max 8 steps), fatal error detection halts execution loop
- **State compression** — Rolling 300-char state summaries prevent context overflow in multi-step plans
- **Anti-hallucination prompts** — Synthesis forbidden from inferring, calculating, or adjusting tool output data
- **HITL safety gate** (Python `auto`) — No tool executes without human approval

---

## Design Decisions

**Why abstract schema descriptions?** Small models (1.5B-3B) exhibit "prompt bleed" — they copy concrete examples from schema descriptions verbatim instead of extracting the user's actual intent. By removing all concrete examples and using only abstract descriptions, the model is forced to reason about the user's input.

**Why `z.coerce.number()` instead of `z.number()`?** A 1.5B model cannot reliably output `45` vs `"45"` in JSON. Coercion at the Zod layer catches this automatically — the app-layer fix that makes the model's imprecision harmless.

**Why 3 retrieval tools instead of just reading whole files?** A 1.5B model with 4096 tokens can't process a 500-line file. `search_codebase` returns 15 file+line previews (~200 tokens). `read_file_chunk` forces the agent to specify exact line ranges. `query_pdf` returns only the 3 most relevant paragraphs. This keeps every tool output under 2000 tokens.

**Why Plan-and-Execute instead of ReAct?** ReAct loops (thought → action → observation → repeat) accumulate full observation histories in context. On a 4096-token model, 3 tool calls with 500-token results already saturate the window. Plan-and-Execute compresses each step's result to 300 chars before the next step sees it — a 10x memory reduction.

**Why lazy-load the embedding model?** `all-MiniLM-L6-v2` is ~80MB. Loading it at startup would add 5-10 seconds to cold start and ~300MB RAM — unacceptable when Ollama is already using 8-12GB. Lazy loading means the model is only fetched on the first `query_pdf` call, and keyword fallback ensures the tool works even without it.

**Why readability + turndown instead of cheerio?** Cheerio-based extraction (used in `fetch_url`) preserves too much boilerplate. Readability strips navbars, sidebars, footers, and ads at the DOM level. Turndown produces clean, compact Markdown. The 3000-char truncation then guarantees the output fits within any SLM's context window.

**Why no simulation?** This is a debugging tool. If Ollama isn't there, the error tells you that.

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

### "Disallowed characters in expression"
The math tool now supports `sqrt()`, `sin()`, `cos()`, `tan()`, `log()`, `log2()`, `log10()`, `abs()`, `pow()`, `floor()`, `ceil()`, `round()`, `pi`, `e`, and `^`. If your expression uses a function not in this list, it will be rejected for safety.

### `read_file_chunk` validation error: "expected number, received string"
This was fixed by switching to `z.coerce.number()`. The model can now output `"45"` and it will be auto-converted. If you see this error after updating, restart the dev server.

### PDF tool says "embedding model unavailable"
The `@xenova/transformers` model downloads on first use (~80MB). If it fails (no internet, OOM), the tool automatically falls back to keyword search. No action needed.

### Plan mode produces bad plans
- Try a larger model (3B+ instead of 1.5B) for the planning phase
- Be more specific in your request ("Search for X in src/lib, then read the function")
- Expand the debug panel to see the raw plan output

### Keyword fallback triggered
If you see `keyword fallback: <tool>` in the console, the model failed to route. This is by design — the safety net catches ~80% of routing failures for models under 3B.

### Model copies schema examples in extraction output
All schema `.describe()` fields now use abstract descriptions with no concrete examples. If you still see bleed, check that the extraction prompt includes the "(Note: Examples provided in the schema are abstract...)" disclaimer.

---

## Research Basis

- **[arXiv 2512.15943]** "Small Language Models for Efficient Agentic Tool Calling" (Dec 2024) — Task-specific schema pruning outperforms scale-based approaches. Motivates JIT schema stripping.
- **[arXiv 2509.18970]** "LLM-based Agents Suffer from Hallucinations: A Survey" (Sep 2025) — Agents hallucinate tool selections and simulate outputs. Motivates anti-hallucination synthesis prompts and factual grounding rules.
- **Plan-and-Solve Prompting** (Wang et al., 2023) — Decomposing complex tasks into sub-goals improves reasoning. Motivates the planning phase.
- **Tool-RAG paradigm** (2024) — Just-in-time schema injection reduces system prompt token weight by 60–80%.
- **Context window saturation** — Models under 8B degrade above 70–80% context fill. Motivates aggressive truncation and state compression.
- **SLM type reliability** — Models under 3B parameters have <60% success rate producing correct JSON types. Motivates `z.coerce` as an application-layer defense.