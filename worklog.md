---
Task ID: 1
Agent: main
Task: Implement 4 retrieval tools + Plan-and-Execute multi-agent architecture

Work Log:
- Installed dependencies: pdf-parse, @xenova/transformers, jsdom, @mozilla/readability, turndown
- Added 4 new tools to src/lib/tools.ts: search_codebase (ripgrep), read_file_chunk (line ranges), query_pdf (CPU RAG with MiniLM-L6-v2), fetch_url_markdown (Readability + Turndown)
- Created src/lib/prompts.ts with Planner, Executor, and Synthesizer system prompts
- Created src/lib/multi-agent-provider.ts with sequential executor loop, state compression, Zod plan validation, and error boundaries
- Updated src/lib/pipeline.ts routing prompt (11 tools) and keyword fallback map (5 new entries)
- Updated src/app/api/models/route.ts with all 11 tool names
- Updated src/app/api/chat/route.ts to support mode="single"|"plan" with SSE event routing
- Updated src/app/page.tsx with Plan Mode toggle, new quick prompt chips, step color map for multi-agent steps
- Fixed all TypeScript errors (pdf-parse ESM/CJS compat, ripgrep error code types, embedding model callable type)
- Updated README.md with full v3 documentation

Stage Summary:
- 11 tools now registered (7 original + 4 new retrieval tools)
- Plan-and-Execute mode available via UI toggle or mode="plan" API parameter
- All src/ TypeScript files pass type check (tsc --noEmit)
- Key files: tools.ts, prompts.ts, multi-agent-provider.ts, pipeline.ts, route.ts, page.tsx, README.md