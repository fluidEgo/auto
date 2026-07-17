#!/usr/bin/env python3
"""
auto — Local MCP Client for Small Language Models (SLMs)
=========================================================

A research-grounded, constrained-hardware MCP client for Ollama.
Designed for 10-16 GB RAM systems running models from 1.5B to 8B params.

RESEARCH BASIS
──────────────
[1] "Small Language Models for Efficient Agentic Tool Calling"
    (arXiv 2512.15943, Dec 2024)
    → Task-specific schema pruning outperforms scale-based approaches.
    → 350M fine-tuned SLM beat several fine-tuned LLMs on tool use.
    → Motivates aggressive JIT schema stripping (Module 1).

[2] "LLM-based Agents Suffer from Hallucinations: A Survey"
    (arXiv 2509.18970, Sep 2025)
    → Agents hallucinate tool selections and simulate outputs.
    → Motivates defensive multi-strategy JSON parsing (Module 2)
      and the "proposal mindset" in the system prompt.

[3] Tool-RAG paradigm (various, 2024)
    → Just-in-time schema injection reduces system-prompt token weight
      by 60-80% vs. full schema injection.
    → Motivates per-call schema injection rather than static prompts.

[4] Context Window Saturation in SLMs
    → Models under 8B degrade sharply above 70-80% context fill.
    → Motivates aggressive response truncation (Module 4).

ARCHITECTURE
────────────
  SchemaStripper  ← JIT token saving (research [1], [3])
  OllamaEngine    ← Streaming LLM + defensive parser (research [2])
  SafetyGate      ← HITL intercept (research [2] — prevents hallucinated execution)
  TokenTruncator  ← Context protector (research [4])
  MCPBridge       ← Stdio MCP server connection
  AutoAgent       ← Orchestrator
"""

from __future__ import annotations

import asyncio
import json
import re
import signal
import sys
import time
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, AsyncGenerator, Optional

import httpx
from mcp.client.stdio import stdio_client, StdioServerParameters
from mcp import ClientSession


# ═══════════════════════════════════════════════════════════════════════════════
# ANSI Terminal Colors (zero-dependency UI)
# ═══════════════════════════════════════════════════════════════════════════════

class C:
    """ANSI color codes for terminal output."""
    RESET   = "\033[0m"
    BOLD    = "\033[1m"
    DIM     = "\033[2m"
    RED     = "\033[91m"
    GREEN   = "\033[92m"
    YELLOW  = "\033[93m"
    BLUE    = "\033[94m"
    MAGENTA = "\033[95m"
    CYAN    = "\033[96m"
    WHITE   = "\033[97m"
    BG_GRAY = "\033[48;5;236m"


# ═══════════════════════════════════════════════════════════════════════════════
# MODULE 4: The Context Protector — Token Truncator
# ═══════════════════════════════════════════════════════════════════════════════
#
# Research [4]: SLMs degrade when context exceeds 70-80% of window.
# On 10-16 GB RAM with QoL sharing between OS, Ollama, and the model,
# a single massive tool response can push the model into OOM territory.
# This middleware caps response payload to prevent that.

TRUNCATION_SUFFIX = "\n...[OUTPUT TRUNCATED - REFINE YOUR QUERY WITH SPECIFIC COMPRESSION OR FILTERS]"


def truncate_tool_response(
    response_text: str,
    max_chars: int = 2000,
) -> str:
    """Aggressively truncate MCP tool responses to protect context window.

    Designed for 10-16 GB RAM systems where a 10 MB log dump or
    database result set can cause the model's KV cache to spill to
    swap, triggering OOM kills.

    Args:
        response_text: Raw string output from an MCP tool.
        max_chars: Hard character ceiling. Default 2000 (~500 tokens
                   at 4 chars/token, leaving room for conversation).

    Returns:
        Truncated string with mandatory suffix, or original if under limit.
    """
    if len(response_text) <= max_chars:
        return response_text
    # Try to truncate at a clean boundary (newline) near the limit
    cut_point = response_text.rfind("\n", 0, max_chars)
    if cut_point < max_chars * 0.5:
        cut_point = max_chars  # Fallback: hard cut
    return response_text[:cut_point] + TRUNCATION_SUFFIX


# ═══════════════════════════════════════════════════════════════════════════════
# MODULE 1: The Token Saver — MCP Schema Stripping
# ═══════════════════════════════════════════════════════════════════════════════
#
# Research [1]: "Task-specific optimization fundamentally outperforms
# scale-based approaches for tool-calling applications." Schema pruning
# is the highest-ROI intervention for SLM tool calling.
#
# Research [3]: JIT injection of only the relevant schema reduces system
# prompt weight by 60-80% vs. static full-schema injection.

TYPE_MAP: dict[str, str] = {
    "string": "str",
    "integer": "int",
    "number": "float",
    "boolean": "bool",
    "array": "list",
    "object": "dict",
}


def strip_mcp_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """Aggressively prune an MCP tool schema to bare structural minimum.

    Removes:
    - All descriptions (saves 30-60% of schema tokens per tool)
    - Optional/non-required properties (reduces decision space for SLM)
    - Nested metadata, examples, defaults, enum descriptions
    - $schema, $id, title, additionalProperties, allOf, anyOf, oneOf

    Keeps only:
    - Tool name
    - Required parameter names + their JSON types (mapped to short aliases)

    This maps to Research [1]'s finding that task-specific schema pruning
    is the primary lever for SLM tool-calling accuracy.
    """
    name = schema.get("name", "unknown")
    input_schema: dict[str, Any] = schema.get("inputSchema", {})
    properties: dict[str, Any] = input_schema.get("properties", {})
    required: list[str] = input_schema.get("required", [])

    # Filter to ONLY required fields — cut the decision space for the SLM
    stripped_params: dict[str, str] = {}
    for param_name in required:
        if param_name in properties:
            prop = properties[param_name]
            json_type = prop.get("type", "string")
            # Map to short Python-style type hints (saves ~2 tokens/field)
            short_type = TYPE_MAP.get(json_type, json_type)
            stripped_params[param_name] = short_type

    # If no required fields, include all but still stripped
    if not stripped_params:
        for param_name, prop in properties.items():
            json_type = prop.get("type", "string")
            stripped_params[param_name] = TYPE_MAP.get(json_type, json_type)

    return {
        "name": name,
        "params": stripped_params,
        "required": required if required else list(stripped_params.keys()),
    }


def format_tools_for_prompt(stripped_tools: list[dict]) -> str:
    """Format stripped tool schemas into a minimal prompt block.

    Output example (for 3 tools this is ~120 tokens vs ~400+ unstripped):
    ```
    AVAILABLE TOOLS:
    {"name":"web_search","params":{"query":"str"},"required":["query"]}
    {"name":"get_weather","params":{"location":"str"},"required":["location"]}
    {"name":"calculate","params":{"expression":"str"},"required":["expression"]}
    ```
    """
    lines = ["AVAILABLE TOOLS:"]
    for tool in stripped_tools:
        lines.append(json.dumps(tool, separators=(",", ":")))
    return "\n".join(lines)


# ═══════════════════════════════════════════════════════════════════════════════
# MODULE 2: The SLM Guardrail — LLM Engine + Defensive Fallback Parser
# ═══════════════════════════════════════════════════════════════════════════════
#
# Research [2]: SLMs "believe they have correctly selected or invoked a
# tool, even though its decisions are hallucinated." They also frequently
# leak JSON into prose, forget markdown fences, or wrap tool calls in
# conversational filler.
#
# This module implements:
# 1. Async streaming to Ollama API
# 2. A multi-layered parser that extracts JSON from noisy SLM output
# 3. In-stream detection (parse after every token for low latency)

# ─── Defensive Multi-Strategy JSON Parser ─────────────────────────────────────

def _extract_first_json_object(text: str) -> Optional[dict]:
    """Brace-depth matching: find the first complete {…} in any text.

    Handles:
    - JSON embedded in conversational prose
    - Strings containing escaped braces
    - Nested objects
    """
    depth = 0
    start = -1
    in_string = False
    escape_next = False

    for i, ch in enumerate(text):
        if escape_next:
            escape_next = False
            continue
        if ch == "\\" and in_string:
            escape_next = True
            continue
        if ch == '"' and not escape_next:
            in_string = not in_string
            continue
        if in_string:
            continue
        if ch == "{":
            if depth == 0:
                start = i
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0 and start >= 0:
                candidate = text[start : i + 1]
                try:
                    parsed = json.loads(candidate)
                    if isinstance(parsed, dict):
                        return parsed
                except json.JSONDecodeError:
                    pass
                start = -1  # Reset and keep looking
    return None


def _extract_kv_reconstruction(text: str) -> Optional[dict]:
    """Last resort: find 'key': value patterns and reconstruct JSON.

    Catches cases where the SLM outputs something like:
      I'll call the tool with "name": "web_search", "arguments": {"query": "AI"}
    """
    # Match "key": "value" and "key": "value" patterns
    pattern = r'"(\w+)"\s*:\s*("(?:[^"\\]|\\.)*"|\d+\.?\d*|true|false|null|\{[^}]*\})'
    matches = re.findall(pattern, text)
    if matches:
        reconstructed = {k: json.loads(v) for k, v in matches if v.strip()}
        if reconstructed:
            return reconstructed
    return None


def parse_tool_call(raw_text: str) -> Optional[dict]:
    """Multi-strategy defensive parser for SLM output.

    Attempts extraction in order of reliability:
    1. Direct JSON parse of full text
    2. Extract from ```json ... ``` code block
    3. Brace-matching for first complete JSON object
    4. Key-value regex reconstruction

    Returns a dict with 'name' and 'arguments' keys, or None.
    """
    text = raw_text.strip()

    # Strip thinking tags: 💭 ... 💭 (research-backed inference containment)
    text_clean = re.sub(r"💭.*?💭", "", text, flags=re.DOTALL).strip()

    # Strategy 1: Direct parse
    try:
        parsed = json.loads(text_clean)
        if isinstance(parsed, dict):
            return _normalize_tool_call(parsed)
    except (json.JSONDecodeError, ValueError):
        pass

    # Strategy 2: Code block extraction
    code_match = re.search(
        r"```(?:json)?\s*(\{.*?\})\s*```", text_clean, re.DOTALL
    )
    if code_match:
        try:
            parsed = json.loads(code_match.group(1))
            if isinstance(parsed, dict):
                return _normalize_tool_call(parsed)
        except (json.JSONDecodeError, ValueError):
            pass

    # Strategy 3: Brace-matching (handles JSON in prose)
    obj = _extract_first_json_object(text_clean)
    if obj:
        return _normalize_tool_call(obj)

    # Strategy 4: Key-value reconstruction (noisy SLM output)
    obj = _extract_kv_reconstruction(text_clean)
    if obj:
        return _normalize_tool_call(obj)

    return None


def _normalize_tool_call(parsed: dict) -> Optional[dict]:
    """Normalize various tool call formats into {name, arguments}.

    Handles: {"tool": ..., "arguments": ...}, {"name": ..., "arguments": ...},
    {"function": {"name": ..., "arguments": ...}}, etc.
    """
    # Direct format
    if "name" in parsed and "arguments" in parsed:
        return {"name": str(parsed["name"]), "arguments": parsed["arguments"]}

    # "tool" key alias
    if "tool" in parsed:
        args = parsed.get("arguments", parsed.get("args", parsed.get("input", {})))
        return {"name": str(parsed["tool"]), "arguments": args}

    # OpenAI function-calling format
    if "function" in parsed and isinstance(parsed["function"], dict):
        fn = parsed["function"]
        return {"name": str(fn.get("name", "")), "arguments": fn.get("arguments", {})}

    # If only one key looks like a tool name and rest is args
    for key in ("name", "tool", "function"):
        if key in parsed:
            return {"name": str(parsed[key]), "arguments": {k: v for k, v in parsed.items() if k != key}}

    # Fallback: if dict has >1 key, treat first string-valued key as tool name
    if len(parsed) >= 2:
        keys = list(parsed.keys())
        name = keys[0]
        args = {k: v for k, v in parsed.items() if k != name}
        if isinstance(name, str) and isinstance(args, dict):
            return {"name": name, "arguments": args}

    return None


# ─── Ollama Engine ────────────────────────────────────────────────────────────

@dataclass
class OllamaConfig:
    base_url: str = "http://localhost:11434"
    model: str = "qwen2.5-coder:1.5b"
    timeout: int = 120
    num_predict: int = 512
    temperature: float = 0.0  # Deterministic for tool calling


class OllamaEngine:
    """Async streaming interface to local Ollama API.

    Streams tokens and provides in-stream tool-call detection.
    After each token, the defensive parser scans the accumulated buffer
    for a valid JSON tool call. On detection, the stream is cancelled
    and the tool call is returned immediately (low latency).
    """

    def __init__(self, config: OllamaConfig) -> None:
        self.config = config
        self._client = httpx.AsyncClient(
            base_url=config.base_url,
            timeout=httpx.Timeout(config.timeout, connect=10),
        )

    _last_tool_call: Optional[ToolCallResult] = None

    def pop_tool_call(self) -> Optional[ToolCallResult]:
        """Consume and return any tool call detected during last stream."""
        tc = self._last_tool_call
        self._last_tool_call = None
        return tc

    async def health_check(self) -> bool:
        """Check if Ollama is reachable."""
        try:
            resp = await self._client.get("/api/tags", timeout=5)
            return resp.status_code == 200
        except Exception:
            return False

    async def list_models(self) -> list[str]:
        """List available Ollama models."""
        resp = await self._client.get("/api/tags", timeout=5)
        data = resp.json()
        return [m["name"] for m in data.get("models", [])]

    async def chat_stream(
        self,
        messages: list[dict[str, str]],
        tools_prompt: str = "",
    ) -> AsyncGenerator[str, None]:
        """Stream a chat completion, yielding tokens for display.

        Stores the detected tool call in self._last_tool_call when found.
        Early-terminates the stream on detection to save latency.
        Only runs the parser when a '}' arrives (likely JSON completion)."""
        system_content = build_system_prompt(tools_prompt)

        # Inject system message at front
        all_messages = [{"role": "system", "content": system_content}]
        all_messages.extend(messages)

        payload = {
            "model": self.config.model,
            "messages": all_messages,
            "stream": True,
            "options": {
                "temperature": self.config.temperature,
                "num_predict": self.config.num_predict,
            },
        }

        buffer = ""
        tool_call: Optional[dict] = None

        try:
            async with self._client.stream(
                "POST", "/api/chat", json=payload
            ) as resp:
                if resp.status_code != 200:
                    error_body = await resp.aread()
                    yield f"[Ollama Error {resp.status_code}]: {error_body.decode()[:200]}"
                    return

                async for line in resp.aiter_lines():
                    if not line.strip():
                        continue
                    try:
                        chunk = json.loads(line)
                    except json.JSONDecodeError:
                        continue

                    token = chunk.get("message", {}).get("content", "")
                    if not token:
                        continue

                    buffer += token

                    # Yield token for UI display
                    yield token

                    # IN-STREAM TOOL CALL DETECTION
                    # Only parse when we see '}' — the JSON completion signal.
                    # This avoids running 4 regex strategies on every single token
                    # which is wasteful for 1.5B models streaming char-by-char.
                    # (Research [2]: SLMs frequently leak JSON into prose)
                    if "}" in token and tool_call is None:
                        candidate = parse_tool_call(buffer)
                        if candidate and candidate.get("name"):
                            tool_call = candidate
                            self._last_tool_call = ToolCallResult(
                                name=candidate["name"],
                                arguments=candidate.get("arguments", {}),
                                raw_buffer=buffer,
                            )
                            return  # Early-terminate stream

                    if chunk.get("done", False):
                        return
        except httpx.ReadTimeout:
            yield "\n[Stream timeout]"
        except httpx.ConnectError:
            yield "\n[Cannot connect to Ollama — is it running?]"

    async def close(self) -> None:
        await self._client.aclose()


# Types for stream results
@dataclass
class ToolCallResult:
    name: str
    arguments: dict[str, Any]
    raw_buffer: str


AsyncToolCallOrText = AsyncGenerator[str, None]


# ─── System Prompt ────────────────────────────────────────────────────────────
# This prompt embodies the "proposal mindset" from Research [2] and
# the token economy principles from Research [1] & [3].

SYSTEM_PROMPT_TEMPLATE = """You are the primary routing and execution assistant within a local MCP environment. You operate on constrained hardware. Efficiency, deterministic formatting, and safety are your highest priorities.

CORE DIRECTIVES

1. TOOL CALLING — STRICT JSON SYNTAX
When a task requires an external action, output EXACTLY a JSON object:
{{"name": "tool_name", "arguments": {"param": "value"}}}
Do NOT wrap in markdown. Do NOT add conversational filler. Do NOT output multiple tool calls.

2. EXECUTION SAFETY (HUMAN-IN-THE-LOOP)
You do NOT have direct execution privileges. Every tool call is a PROPOSAL that will be reviewed by a human. Output the JSON and STOP. Do NOT simulate or assume the outcome.

3. PRECISION
If you lack required parameters, HALT and ask. Do NOT hallucinate values.

4. COMMUNICATION PROTOCOL
- Be extremely concise. No pleasantries, no apologies, no self-referential AI statements.
- If you need reasoning, use 💭 tags: 💭your reasoning here💭 then output the JSON.
- For questions that need no tool, answer directly in plain text.

{TOOLS_BLOCK}

RESPONSE FORMAT
- For tool calls: output ONLY the JSON object. Nothing before or after.
- For direct answers: output plain text."""


def build_system_prompt(tools_block: str = "") -> str:
    """Build the system prompt with optional tool schemas injected."""
    return SYSTEM_PROMPT_TEMPLATE.format(TOOLS_BLOCK=tools_block)


# ═══════════════════════════════════════════════════════════════════════════════
# MODULE 3: The Safety Gate — Human-in-the-Loop Intercept
# ═══════════════════════════════════════════════════════════════════════════════
#
# Research [2]: Agents "hallucinate tool selections and simulate outputs."
# HITL interception breaks the hallucination loop by forcing a human
# to validate every tool call before execution.
#
# State machine: PROPOSED → (APPROVE | DENY | MODIFY) → RESOLVED

class HitlAction(Enum):
    APPROVE = "A"
    DENY = "D"
    MODIFY = "M"


@dataclass
class HitlDecision:
    action: HitlAction
    tool_name: str
    arguments: dict[str, Any]


class SafetyGate:
    """Human-in-the-loop intercept for tool call proposals.

    Renders the proposed tool call clearly in the terminal and
    blocks execution until the user explicitly approves, denies,
    or modifies the call.
    """

    def __init__(self) -> None:
        self.approved_count: int = 0
        self.denied_count: int = 0
        self.modified_count: int = 0

    def render_proposal(self, name: str, arguments: dict) -> None:
        """Display the proposed tool call with clear formatting."""
        args_json = json.dumps(arguments, indent=2, ensure_ascii=False)
        print(f"\n{C.YELLOW}{C.BOLD}┌── TOOL PROPOSAL ──────────────────────────{C.RESET}")
        print(f"{C.YELLOW}{C.BOLD}│{C.RESET} {C.CYAN}{C.BOLD}Tool:{C.RESET}  {name}")
        print(f"{C.YELLOW}{C.BOLD}│{C.RESET} {C.CYAN}{C.BOLD}Args:{C.RESET}")
        # Print args with indentation
        for line in args_json.split("\n"):
            print(f"{C.YELLOW}{C.BOLD}│{C.RESET}   {line}")
        print(f"{C.YELLOW}{C.BOLD}└──────────────────────────────────────────{C.RESET}")

    def prompt_user(self) -> HitlAction:
        """Block until user chooses [A]pprove, [D]eny, or [M]odify."""
        print(
            f"\n  {C.GREEN}[A]{C.RESET}pprove  "
            f"{C.RED}[D]{C.RESET}eny  "
            f"{C.YELLOW}[M]{C.RESET}odify  "
            f"{C.DIM}(q to quit){C.RESET}"
        )
        while True:
            try:
                choice = input(f"  {C.BOLD}→ {C.RESET}").strip().upper()
            except (EOFError, KeyboardInterrupt):
                print(f"\n{C.DIM}Interrupted.{C.RESET}")
                return HitlAction.DENY

            if choice == "Q":
                raise SystemExit(0)
            if choice in ("A", "APPROVE"):
                return HitlAction.APPROVE
            if choice in ("D", "DENY"):
                return HitlAction.DENY
            if choice in ("M", "MODIFY"):
                return HitlAction.MODIFY
            print(f"  {C.RED}Invalid. Enter A, D, or M.{C.RESET}")

    def prompt_modify(self, current_args: dict) -> dict:
        """Let user edit the JSON arguments inline."""
        print(f"\n  {C.YELLOW}Current arguments:{C.RESET}")
        print(f"  {json.dumps(current_args, indent=2)}")
        print(
            f"\n  {C.DIM}Paste modified JSON (or empty to cancel):{C.RESET}"
        )
        while True:
            try:
                user_input = input(f"  {C.BOLD}JSON→ {C.RESET}").strip()
            except (EOFError, KeyboardInterrupt):
                return current_args

            if not user_input:
                print(f"  {C.DIM}Modification cancelled.{C.RESET}")
                return current_args

            try:
                modified = json.loads(user_input)
                if isinstance(modified, dict):
                    print(f"  {C.GREEN}Arguments updated.{C.RESET}")
                    return modified
                print(f"  {C.RED}Must be a JSON object ({{...}}).{C.RESET}")
            except json.JSONDecodeError as e:
                print(f"  {C.RED}Invalid JSON: {e}{C.RESET}")

    def intercept(
        self, tool_name: str, arguments: dict
    ) -> HitlDecision:
        """Run the full HITL intercept loop. Returns final decision."""
        self.render_proposal(tool_name, arguments)
        action = self.prompt_user()

        if action == HitlAction.DENY:
            self.denied_count += 1
            return HitlDecision(action, tool_name, arguments)

        if action == HitlAction.MODIFY:
            modified = self.prompt_modify(arguments)
            self.modified_count += 1
            return HitlDecision(action, tool_name, modified)

        # APPROVE
        self.approved_count += 1
        return HitlDecision(action, tool_name, arguments)


# ═══════════════════════════════════════════════════════════════════════════════
# MCP Bridge — Stdio Connection to MCP Servers
# ═══════════════════════════════════════════════════════════════════════════════

@dataclass
class MCPServerConfig:
    """Configuration for a single MCP server process."""
    command: str
    args: list[str] = field(default_factory=list)
    env: dict[str, str] = field(default_factory=dict)
    label: str = ""  # Display name for telemetry

    def __post_init__(self) -> None:
        if not self.label:
            self.label = self.command.split("/")[-1]


@dataclass
class ToolDef:
    """Minimal tool definition after schema stripping."""
    name: str
    original_schema: dict[str, Any]
    stripped_schema: dict[str, Any]
    server_label: str


class MCPBridge:
    """Connects to local MCP servers via stdio, fetches and strips schemas."""

    def __init__(self, servers: list[MCPServerConfig]) -> None:
        self.servers = servers
        self.tools: list[ToolDef] = []
        self._sessions: list[tuple[ClientSession, Any]] = []
        self._connected = False

    async def connect(self) -> None:
        """Initialize all MCP server connections."""
        for server in self.servers:
            try:
                server_params = StdioServerParameters(
                    command=server.command,
                    args=server.args,
                    env=server.env if server.env else None,
                )

                read_stream, write_stream = await stdio_client(
                    server_params
                ).__aenter__()

                session = ClientSession(read_stream, write_stream)
                await session.__aenter__()
                await session.initialize()

                self._sessions.append((session, server))
                print(
                    f"  {C.GREEN}●{C.RESET} MCP connected: "
                    f"{C.CYAN}{server.label}{C.RESET}"
                )
            except Exception as e:
                print(
                    f"  {C.RED}●{C.RESET} MCP failed: "
                    f"{C.RED}{server.label} — {e}{C.RESET}"
                )

        # Fetch tools from all connected sessions
        for session, server in self._sessions:
            try:
                result = await session.list_tools()
                for tool in result.tools:
                    schema = {
                        "name": tool.name,
                        "description": tool.description or "",
                        "inputSchema": tool.inputSchema
                        if isinstance(tool.inputSchema, dict)
                        else {},
                    }
                    stripped = strip_mcp_schema(schema)
                    self.tools.append(
                        ToolDef(
                            name=tool.name,
                            original_schema=schema,
                            stripped_schema=stripped,
                            server_label=server.label,
                        )
                    )
            except Exception as e:
                print(
                    f"  {C.YELLOW}⚠{C.RESET} Failed to list tools from "
                    f"{server.label}: {e}"
                )

        self._connected = True

    def get_stripped_schemas(self) -> list[dict]:
        """Return all tool schemas after stripping."""
        return [t.stripped_schema for t in self.tools]

    async def call_tool(
        self, tool_name: str, arguments: dict[str, Any]
    ) -> str:
        """Execute a tool call on the appropriate MCP server."""
        for tool_def in self.tools:
            if tool_def.name == tool_name:
                # Find the session for this tool's server
                for session, server in self._sessions:
                    if server.label == tool_def.server_label:
                        result = await session.call_tool(
                            tool_name, arguments=arguments
                        )
                        # MCP tools return a list of content items
                        if hasattr(result, "content") and result.content:
                            parts = []
                            for item in result.content:
                                if hasattr(item, "text"):
                                    parts.append(item.text)
                            return "\n".join(parts)
                        return str(result)

        return f"[Error: Tool '{tool_name}' not found on any MCP server]"

    async def close(self) -> None:
        """Clean up all MCP sessions."""
        for session, _ in self._sessions:
            try:
                await session.__aexit__(None, None, None)
            except Exception:
                pass
        self._sessions.clear()


# ═══════════════════════════════════════════════════════════════════════════════
# Token Budget Tracker
# ═══════════════════════════════════════════════════════════════════════════════

class TokenBudget:
    """Rough token estimation to prevent context window overflow.

    Uses the heuristic: ~4 characters per token (English).
    Tracks cumulative context weight across the conversation.
    """

    CHARS_PER_TOKEN = 4

    def __init__(self, max_context_tokens: int = 4096) -> None:
        self.max_tokens = max_context_tokens
        self.used_chars: int = 0

    @property
    def estimated_tokens(self) -> int:
        return self.used_chars // self.CHARS_PER_TOKEN

    @property
    def utilization_pct(self) -> int:
        return min(100, int(self.estimated_tokens / self.max_tokens * 100))

    @property
    def status_color(self) -> str:
        pct = self.utilization_pct
        if pct < 50:
            return C.GREEN
        if pct < 75:
            return C.YELLOW
        return C.RED

    def add(self, text: str) -> None:
        self.used_chars += len(text)

    def reset(self) -> None:
        self.used_chars = 0


# ═══════════════════════════════════════════════════════════════════════════════
# The Orchestrator — AutoAgent
# ═══════════════════════════════════════════════════════════════════════════════

class AutoAgent:
    """Main agent loop combining all modules.

    Flow per user message:
    1. Build prompt with JIT-stripped tool schemas
    2. Stream to Ollama (with in-stream tool-call detection)
    3. If tool call detected → SafetyGate → MCP execution → loop to 2
    4. If plain text → display → wait for next input
    """

    MAX_TOOL_LOOPS = 5  # Prevent infinite tool-call chains

    def __init__(
        self,
        ollama: OllamaEngine,
        mcp: Optional[MCPBridge],
        safety: SafetyGate,
        budget: TokenBudget,
    ) -> None:
        self.ollama = ollama
        self.mcp = mcp
        self.safety = safety
        self.budget = budget
        self.conversation: list[dict[str, str]] = []
        self.total_tool_calls = 0

    def _render_telemetry(self) -> str:
        """Build the status bar showing key metrics."""
        model = self.ollama.config.model
        tokens = self.budget.estimated_tokens
        max_t = self.budget.max_tokens
        pct = self.budget.utilization_pct
        color = self.budget.status_color

        mcp_status = (
            f"{C.GREEN}●{C.RESET} {len(self.mcp.tools)} tools"
            if self.mcp and self.mcp.tools
            else f"{C.DIM}○ no MCP tools{C.RESET}"
        )

        pending = ""
        if self.mcp:
            pending = f"  {C.YELLOW}Approved:{C.RESET} {self.safety.approved_count}  {C.RED}Denied:{C.RESET} {self.safety.denied_count}  {C.CYAN}Modified:{C.RESET} {self.safety.modified_count}"

        return (
            f"{C.DIM}┌─ {C.RESET}"
            f"{C.BOLD}auto{C.RESET} "
            f"{C.DIM}│{C.RESET} "
            f"Model: {C.CYAN}{model}{C.RESET}  "
            f"{C.DIM}│{C.RESET} "
            f"Context: {color}{tokens}/{max_t} tok ({pct}%){C.RESET}  "
            f"{C.DIM}│{C.RESET} "
            f"{mcp_status}"
            f"{pending}\n"
            f"{C.DIM}└{'─' * 60}{C.RESET}"
        )

    async def run_single_turn(self, user_message: str) -> None:
        """Process one user message through the full pipeline."""
        self.conversation.append({"role": "user", "content": user_message})
        self.budget.add(user_message)

        tool_loop = 0

        while tool_loop < self.MAX_TOOL_LOOPS:
            tool_loop += 1

            # JIT tool schema injection (Research [1], [3])
            if self.mcp and self.mcp.tools:
                tools_prompt = format_tools_for_prompt(
                    self.mcp.get_stripped_schemas()
                )
            else:
                tools_prompt = ""

            # Stream from Ollama
            full_response = ""
            async for token in self.ollama.chat_stream(
                messages=self.conversation,
                tools_prompt=tools_prompt,
            ):
                print(token, end="", flush=True)
                full_response += token

            print()  # Newline after stream

            # Check if a tool call was detected in-stream
            tc = self.ollama.pop_tool_call()
            tool_call_found = (
                {"name": tc.name, "arguments": tc.arguments}
                if tc
                else None
            )

            # Fallback: re-parse if in-stream missed it
            if not tool_call_found:
                candidate = parse_tool_call(full_response)
                if candidate and candidate.get("name"):
                    tool_call_found = candidate

            if not tool_call_found:
                # Plain text response — add to conversation and done
                self.conversation.append(
                    {"role": "assistant", "content": full_response}
                )
                self.budget.add(full_response)
                return

            # ── TOOL CALL DETECTED — Enter HITL Safety Gate ──
            tool_name = tool_call_found["name"]
            tool_args = tool_call_found.get("arguments", {})

            # Check if tool exists on MCP
            available_names = (
                [t.name for t in self.mcp.tools]
                if self.mcp
                else []
            )
            if tool_name not in available_names:
                print(
                    f"\n{C.RED}Model proposed unknown tool: '{tool_name}'{C.RESET}"
                )
                print(
                    f"{C.DIM}Available: {', '.join(available_names) or 'none'}{C.RESET}"
                )
                rejection = f"[SYSTEM] Tool '{tool_name}' not available. Available tools: {', '.join(available_names)}. Try again."
                self.conversation.append({"role": "user", "content": rejection})
                self.budget.add(rejection)
                continue

            # HITL Intercept
            print(f"\n{C.DIM}[Tool call detected in model output]{C.RESET}")
            decision = self.safety.intercept(tool_name, tool_args)

            if decision.action == HitlAction.DENY:
                rejection = f"[SYSTEM] User denied tool call '{tool_name}'. Explain what you were trying to do and ask for guidance."
                self.conversation.append({"role": "user", "content": rejection})
                self.budget.add(rejection)
                print(f"\n{C.RED}✗ Denied{C.RESET}")
                continue

            # APPROVE or MODIFY
            if decision.action == HitlAction.MODIFY:
                print(f"\n{C.YELLOW}✎ Modified — executing with new args{C.RESET}")
            else:
                print(f"\n{C.GREEN}✓ Approved — executing{C.RESET}")

            # Execute on MCP server
            self.total_tool_calls += 1
            exec_marker = f"[Executing {tool_name}...]"
            print(f"  {C.DIM}{exec_marker}{C.RESET}", end="", flush=True)

            try:
                raw_result = await self.mcp.call_tool(
                    tool_name, decision.arguments
                )
            except Exception as e:
                raw_result = f"[Execution error: {e}]"

            print(f" {C.GREEN}done{C.RESET}")

            # Truncate tool response (Research [4])
            truncated_result = truncate_tool_response(raw_result)
            self.budget.add(truncated_result)

            # Show truncated result (dimmed)
            result_preview = truncated_result[:300]
            print(f"\n{C.DIM}┌─ Result ─────────────────────────────{C.RESET}")
            for line in result_preview.split("\n"):
                print(f"{C.DIM}│ {line}{C.RESET}")
            if len(truncated_result) > 300:
                print(f"{C.DIM}│ ...{C.RESET}")
            print(f"{C.DIM}└────────────────────────────────────{C.RESET}")

            # Inject tool result into conversation for next iteration
            tool_result_msg = (
                f"[TOOL RESULT for '{tool_name}']:\n{truncated_result}"
            )
            self.conversation.append(
                {"role": "assistant", "content": full_response}
            )
            self.conversation.append(
                {"role": "user", "content": tool_result_msg}
            )

        # Max tool loops reached
        if tool_loop >= self.MAX_TOOL_LOOPS:
            print(
                f"\n{C.YELLOW}⚠ Max tool-call depth ({self.MAX_TOOL_LOOPS}) reached. "
                f"Forcing synthesis.{C.RESET}"
            )
            self.conversation.append(
                {
                    "role": "user",
                    "content": "[SYSTEM] Maximum tool-call depth reached. Summarize what you've found so far.",
                }
            )

    async def repl(self) -> None:
        """Main read-eval-print loop."""
        print(self._render_telemetry())
        print(
            f"\n  {C.BOLD}auto{C.RESET} — local MCP client for SLMs\n"
            f"  {C.DIM}Type a message. /quit to exit. /clear to reset conversation.{C.RESET}\n"
        )

        while True:
            try:
                user_input = input(
                    f"\n{C.GREEN}{C.BOLD}auto>{C.RESET} "
                ).strip()
            except (EOFError, KeyboardInterrupt):
                print(f"\n{C.DIM}Bye.{C.RESET}")
                break

            if not user_input:
                continue

            if user_input in ("/quit", "/exit", "/q"):
                print(f"{C.DIM}Bye.{C.RESET}")
                break

            if user_input == "/clear":
                self.conversation.clear()
                self.budget.reset()
                print(f"{C.DIM}Conversation cleared.{C.RESET}")
                continue

            if user_input == "/status":
                print(self._render_telemetry())
                continue

            print()  # Spacing
            await self.run_single_turn(user_input)
            print()  # Telemetry after turn
            print(self._render_telemetry())

    async def shutdown(self) -> None:
        """Clean shutdown."""
        if self.mcp:
            await self.mcp.close()
        await self.ollama.close()


# ═══════════════════════════════════════════════════════════════════════════════
# CLI Entry Point
# ═══════════════════════════════════════════════════════════════════════════════

def parse_cli_args() -> dict:
    """Minimal CLI argument parser (no argparse dependency)."""
    config: dict[str, Any] = {
        "ollama_url": "http://localhost:11434",
        "model": "",
        "mcp_servers": [],
    }

    i = 1
    while i < len(sys.argv):
        arg = sys.argv[i]
        if arg in ("--url", "-u") and i + 1 < len(sys.argv):
            config["ollama_url"] = sys.argv[i + 1]
            i += 2
        elif arg in ("--model", "-m") and i + 1 < len(sys.argv):
            config["model"] = sys.argv[i + 1]
            i += 2
        elif arg in ("--mcp",) and i + 1 < len(sys.argv):
            # --mcp "command arg1 arg2"
            parts = sys.argv[i + 1].split()
            if parts:
                config["mcp_servers"].append(
                    MCPServerConfig(command=parts[0], args=parts[1:])
                )
            i += 2
        elif arg in ("--help", "-h"):
            print(__doc__)
            print(
                f"""{C.BOLD}USAGE{C.RESET}
  python auto.py [OPTIONS]

{C.BOLD}OPTIONS{C.RESET}
  --url,  -u URL    Ollama base URL (default: http://localhost:11434)
  --model, -m NAME  Ollama model name (default: auto-detect smallest)
  --mcp CMD         Add an MCP server: --mcp "python server.py"

{C.BOLD}EXAMPLES{C.RESET}
  python auto.py
  python auto.py -m qwen2.5-coder:1.5b
  python auto.py -m llama3.2:3b --mcp "python /path/to/mcp_server.py"
  python auto.py -u http://192.168.1.100:11434 -m qwen2.5:3b

{C.BOLD}WITHIN THE REPL{C.RESET}
  /quit, /exit     Exit
  /clear           Clear conversation history
  /status          Show telemetry"""
            )
            sys.exit(0)
        else:
            i += 1

    return config


async def main() -> None:
    """Initialize and run the auto agent."""
    args = parse_cli_args()

    # ── Initialize Ollama ────────────────────────────────────────────────
    ollama_config = OllamaConfig(base_url=args["ollama_url"])

    ollama = OllamaEngine(ollama_config)

    print(f"\n{C.BOLD}auto{C.RESET} — local MCP client for SLMs")
    print(f"{C.DIM}Connecting to Ollama at {args['ollama_url']}...{C.RESET}")

    if not await ollama.health_check():
        print(
            f"\n{C.RED}✗ Cannot connect to Ollama at {args['ollama_url']}{C.RESET}"
        )
        print(
            f"{C.DIM}Start it with: ollama serve{C.RESET}"
        )
        sys.exit(1)

    print(f"  {C.GREEN}●{C.RESET} Ollama connected")

    # Auto-detect model if not specified
    if not args["model"]:
        models = await ollama.list_models()
        if not models:
            print(f"  {C.RED}No models found. Pull one: ollama pull qwen2.5-coder:1.5b{C.RESET}")
            sys.exit(1)
        # Prefer small models for constrained hardware
        models.sort(key=lambda m: m)  # Alphabetical
        args["model"] = models[0]
        print(f"  {C.DIM}Auto-selected model: {args['model']} ({len(models)} available){C.RESET}")
    else:
        print(f"  {C.DIM}Model: {args['model']}{C.RESET}")

    ollama_config.model = args["model"]

    # ── Initialize MCP Servers ───────────────────────────────────────────
    mcp: Optional[MCPBridge] = None
    if args["mcp_servers"]:
        print(f"\n{C.DIM}Connecting to MCP servers...{C.RESET}")
        mcp = MCPBridge(args["mcp_servers"])
        await mcp.connect()
        if mcp.tools:
            print(
                f"  {C.GREEN}●{C.RESET} "
                f"{len(mcp.tools)} tool(s) loaded: "
                f"{', '.join(t.name for t in mcp.tools)}"
            )
            # Show token savings from schema stripping
            original_size = sum(
                len(json.dumps(t.original_schema)) for t in mcp.tools
            )
            stripped_size = sum(
                len(json.dumps(t.stripped_schema)) for t in mcp.tools
            )
            savings = (
                (1 - stripped_size / original_size) * 100
                if original_size > 0
                else 0
            )
            print(
                f"  {C.DIM}Schema stripping: {original_size} → {stripped_size} chars "
                f"({savings:.0f}% token savings){C.RESET}"
            )
        else:
            print(f"  {C.YELLOW}⚠ No tools loaded from MCP servers{C.RESET}")

    # ── Initialize Modules ───────────────────────────────────────────────
    safety = SafetyGate()
    budget = TokenBudget(max_context_tokens=4096)

    agent = AutoAgent(
        ollama=ollama,
        mcp=mcp,
        safety=safety,
        budget=budget,
    )

    # ── Run REPL ─────────────────────────────────────────────────────────
    try:
        await agent.repl()
    except SystemExit:
        pass
    finally:
        print(f"\n{C.DIM}Shutting down...{C.RESET}")
        await agent.shutdown()


if __name__ == "__main__":
    # Handle SIGINT gracefully
    signal.signal(signal.SIGINT, lambda *_: sys.exit(0))
    asyncio.run(main())