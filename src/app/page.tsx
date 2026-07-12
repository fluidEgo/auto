"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import {
  Send,
  ChevronDown,
  Trash2,
  Loader2,
  Plug,
  Unplug,
  ListOrdered,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/* ═══════════════════════════════════════════════════════════════════════════
   Types
   ═══════════════════════════════════════════════════════════════════════════ */

interface DebugStep {
  step: string;
  systemPrompt: string;
  userPrompt: string;
  rawOutput: string;
  parsed?: unknown;
  durationMs: number;
  error?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  debugLog: DebugStep[];
  toolUsed?: string | null;
  toolResult?: unknown;
  error?: string;
  isStreaming?: boolean;
}

/* ═══════════════════════════════════════════════════════════════════════════
   Step color map
   ═══════════════════════════════════════════════════════════════════════════ */

const STEP_STYLE: Record<string, string> = {
  routing: "bg-amber-50 border-amber-200 text-amber-800",
  extraction: "bg-sky-50 border-sky-200 text-sky-800",
  execution: "bg-emerald-50 border-emerald-200 text-emerald-800",
  synthesis: "bg-violet-50 border-violet-200 text-violet-800",
  direct_synthesis: "bg-stone-50 border-stone-200 text-stone-700",
  planning: "bg-orange-50 border-orange-200 text-orange-800",
  exec_step_1: "bg-emerald-50 border-emerald-200 text-emerald-800",
  exec_step_2: "bg-emerald-50 border-emerald-300 text-emerald-900",
  exec_step_3: "bg-emerald-100 border-emerald-300 text-emerald-900",
};

// Dynamic color for any exec_step_N
function getStepStyle(stepName: string): string {
  if (STEP_STYLE[stepName]) return STEP_STYLE[stepName];
  if (stepName.startsWith("exec_step_")) return STEP_STYLE["exec_step_3"];
  if (stepName === "synthesis") return STEP_STYLE["synthesis"];
  return "bg-stone-50 border-stone-200 text-stone-700";
}

/* ═══════════════════════════════════════════════════════════════════════════
   StepCard — expandable debug card for one pipeline step
   ═══════════════════════════════════════════════════════════════════════════ */

function StepCard({ step }: { step: DebugStep }) {
  const [open, setOpen] = useState(false);
  const cls = getStepStyle(step.step);

  return (
    <div className={`rounded border p-2 text-xs ${cls}`}>
      {/* Header row */}
      <button
        type="button"
        className="flex w-full items-center gap-2 cursor-pointer text-left"
        onClick={() => setOpen(!open)}
      >
        <span className="font-mono text-[11px] font-bold uppercase tracking-wider">
          {step.step}
        </span>
        <span className="opacity-60">{step.durationMs}ms</span>
        {step.error && (
          <span className="font-medium text-red-600">
            ⚠ {step.error.slice(0, 80)}
          </span>
        )}
        <ChevronDown
          size={13}
          className={`ml-auto shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {/* Expandable raw data */}
      {open && (
        <div className="mt-2 space-y-2 font-mono text-[11px] leading-relaxed">
          {step.systemPrompt && (
            <FieldBlock label="System Prompt" value={step.systemPrompt} />
          )}
          {step.userPrompt && (
            <FieldBlock
              label="User Prompt"
              value={step.userPrompt}
              maxLen={600}
            />
          )}
          <FieldBlock label="Raw LLM Output" value={step.rawOutput} />
          {step.parsed !== undefined && (
            <div>
              <Label>Parsed</Label>
              <pre className="mt-0.5 whitespace-pre-wrap rounded border border-emerald-200 bg-emerald-50/80 p-2">
                {JSON.stringify(step.parsed, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* Small helpers to reduce repetition */

function Label({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-0.5 text-[10px] uppercase tracking-wider text-gray-400">
      {children}
    </div>
  );
}

function FieldBlock({
  label,
  value,
  maxLen,
}: {
  label: string;
  value: string;
  maxLen?: number;
}) {
  const display =
    maxLen && value.length > maxLen
      ? value.slice(0, maxLen) + "\n... (truncated)"
      : value;
  return (
    <div>
      <Label>{label}</Label>
      <pre className="mt-0.5 whitespace-pre-wrap rounded border border-white/60 bg-white/60 p-2">
        {display}
      </pre>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   DebugPanel — collapsible panel showing all pipeline steps
   ═══════════════════════════════════════════════════════════════════════════ */

function DebugPanel({ debugLog }: { debugLog: DebugStep[] }) {
  const [open, setOpen] = useState(false);
  const totalMs = debugLog.reduce((s, d) => s + d.durationMs, 0);
  const hasError = debugLog.some((d) => d.error);

  return (
    <div className="mt-2 overflow-hidden rounded-lg border">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs font-medium transition-colors ${
          hasError
            ? "bg-red-50 text-red-700 hover:bg-red-100"
            : "bg-gray-50 text-gray-600 hover:bg-gray-100"
        }`}
      >
        <ChevronDown
          size={13}
          className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
        <span>Pipeline Debug</span>
        <span className="opacity-50">
          {debugLog.length} steps · {totalMs}ms
        </span>
        {hasError && (
          <span className="ml-auto font-bold text-red-500">!</span>
        )}
      </button>
      {open && (
        <div className="space-y-2 bg-gray-50/50 p-2">
          {debugLog.map((d, i) => (
            <StepCard key={i} step={d} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   Main Page
   ═══════════════════════════════════════════════════════════════════════════ */

export default function Home() {
  /* ── connection state ───────────────────────────────────────────── */
  const [ollamaUrl, setOllamaUrl] = useState("http://localhost:11434");
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [connStatus, setConnStatus] = useState<
    "idle" | "connecting" | "connected" | "error"
  >("idle");
  const [connError, setConnError] = useState("");

  /* ── chat state ─────────────────────────────────────────────────── */
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [planMode, setPlanMode] = useState(false);

  /* ── refs ───────────────────────────────────────────────────────── */
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);

  /* ── auto-scroll on new messages ────────────────────────────────── */
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  /* ── connect to Ollama ──────────────────────────────────────────── */
  const connect = useCallback(async () => {
    setConnStatus("connecting");
    setConnError("");
    try {
      const res = await fetch(
        `/api/models?baseUrl=${encodeURIComponent(ollamaUrl)}`
      );
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (!data.models?.length) {
        throw new Error(
          "No models found. Pull one: ollama pull qwen2.5:3b"
        );
      }
      setModels(data.models.map((m: { name: string }) => m.name));
      if (!data.models.find((m: { name: string }) => m.name === selectedModel)) {
        setSelectedModel(data.models[0].name);
      }
      setConnStatus("connected");
    } catch (err) {
      setConnStatus("error");
      setConnError(err instanceof Error ? err.message : "Connection failed");
      setModels([]);
      setSelectedModel("");
    }
  }, [ollamaUrl, selectedModel]);

  /* ── send a message through the pipeline ────────────────────────── */
  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || !selectedModel || loading || connStatus !== "connected")
      return;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: text,
      debugLog: [],
    };
    const botMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
      debugLog: [],
      isStreaming: true,
    };

    setMessages((prev) => [...prev, userMsg, botMsg]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: ollamaUrl,
          model: selectedModel,
          message: text,
          mode: planMode ? "plan" : "single",
        }),
      });

      if (!res.ok) {
        const errBody = await res
          .json()
          .catch(() => ({ error: "Request failed" }));
        setMessages((prev) =>
          prev.map((m) =>
            m.id === botMsg.id
              ? {
                  ...m,
                  content: `Error: ${errBody.error}`,
                  error: errBody.error,
                  isStreaming: false,
                }
              : m
          )
        );
        return;
      }

      /* ── SSE parser ──────────────────────────────────────────── */
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let eventType = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";

        for (const line of lines) {
          if (line.startsWith("event: ")) {
            eventType = line.slice(7).trim();
          } else if (line.startsWith("data: ")) {
            try {
              const data = JSON.parse(line.slice(6));
              const mid = botMsg.id; // capture for closure

              if (eventType === "debug") {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === mid
                      ? {
                          ...m,
                          debugLog: [
                            ...(m.debugLog || []),
                            data as DebugStep,
                          ],
                        }
                      : m
                  )
                );
              } else if (eventType === "token") {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === mid
                      ? { ...m, content: m.content + (data.content || "") }
                      : m
                  )
                );
              } else if (eventType === "done") {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === mid
                      ? {
                          ...m,
                          content: data.response || m.content,
                          toolUsed: data.toolUsed,
                          toolResult: data.toolResult,
                          debugLog: data.debugLog || m.debugLog,
                          error: data.error,
                          isStreaming: false,
                        }
                      : m
                  )
                );
              } else if (eventType === "error") {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === mid
                      ? {
                          ...m,
                          content: `Error: ${data.error}`,
                          error: data.error,
                          isStreaming: false,
                        }
                      : m
                  )
                );
              }
            } catch {
              /* skip malformed JSON */
            }
            eventType = "";
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === botMsg.id
            ? {
                ...m,
                content: `Connection error: ${msg}`,
                error: msg,
                isStreaming: false,
              }
            : m
        )
      );
    } finally {
      setLoading(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [input, selectedModel, loading, connStatus, ollamaUrl, planMode]);

  /* ── keyboard shortcuts ─────────────────────────────────────────── */
  const handleChatKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };
  const handleUrlKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      connect();
    }
  };

  const clearChat = () => {
    setMessages([]);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  /* ═══════════════════════════════════════════════════════════════════
     Render
     ═══════════════════════════════════════════════════════════════════ */
  return (
    <div className="flex h-dvh flex-col bg-white">
      {/* ── Header ──────────────────────────────────────────────── */}
      <header className="shrink-0 border-b bg-gray-50 px-4 py-2.5">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <div>
            <h1 className="text-sm font-semibold text-gray-900">
              SLM Agent Pipeline
            </h1>
            <p className="mt-0.5 text-[11px] leading-none text-gray-400">
              Route → Extract → Execute → Synthesize
            </p>
          </div>
          {messages.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={clearChat}
              className="h-7 w-7 p-0 text-gray-400 hover:text-gray-600"
            >
              <Trash2 size={14} />
            </Button>
          )}
        </div>
      </header>

      {/* ── Connection Bar ──────────────────────────────────────── */}
      <div className="shrink-0 border-b bg-white px-4 py-2.5">
        <div className="mx-auto max-w-3xl space-y-2">
          {/* URL + Connect */}
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-xs font-medium text-gray-500">
              Ollama
            </span>
            <input
              type="text"
              value={ollamaUrl}
              onChange={(e) => setOllamaUrl(e.target.value)}
              onKeyDown={handleUrlKeyDown}
              className="flex-1 rounded border bg-gray-50 px-2 py-1 font-mono text-xs text-gray-700 outline-none focus:ring-1 focus:ring-gray-300"
            />
            <Button
              size="sm"
              variant="outline"
              onClick={connect}
              disabled={connStatus === "connecting"}
              className="shrink-0"
            >
              {connStatus === "connecting" ? (
                <Loader2 size={13} className="animate-spin" />
              ) : connStatus === "connected" ? (
                <Plug size={13} className="text-emerald-600" />
              ) : (
                <Unplug size={13} />
              )}
              <span className="ml-1 text-xs">
                {connStatus === "connecting"
                  ? "..."
                  : connStatus === "connected"
                  ? "Connected"
                  : "Connect"}
              </span>
            </Button>
          </div>

          {/* Model + tools + errors */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
            {connStatus === "connected" && models.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="text-gray-400">Model:</span>
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="rounded border bg-gray-50 px-1.5 py-0.5 font-mono text-xs text-gray-700 outline-none focus:ring-1 focus:ring-gray-300"
                >
                  {models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {connStatus === "connected" && (
              <button
                type="button"
                onClick={() => setPlanMode(!planMode)}
                className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs transition-colors ${
                  planMode
                    ? "border-orange-300 bg-orange-50 text-orange-700"
                    : "border-gray-200 bg-gray-50 text-gray-500 hover:bg-gray-100"
                }`}
              >
                {planMode ? (
                  <ListOrdered size={11} />
                ) : (
                  <Zap size={11} />
                )}
                {planMode ? "Plan Mode" : "Single Tool"}
              </button>
            )}
            {connStatus === "error" && (
              <span className="text-red-500">{connError}</span>
            )}
          </div>
        </div>
      </div>

      {/* ── Chat Area ───────────────────────────────────────────── */}
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
          {/* Empty state */}
          {messages.length === 0 && (
            <div className="py-20 text-center">
              <p className="text-sm text-gray-400">
                {connStatus === "connected"
                  ? "Connected — type a message to test the pipeline."
                  : "Enter your Ollama URL above and click Connect."}
              </p>
              {connStatus === "connected" && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {[
                    "What's the weather in Tokyo?",
                    "Search the web for latest AI news",
                    "Calculate 2^10 + sqrt(144)",
                    "List files in src/lib",
                    "Search codebase for 'handleAuth'",
                    "Get markdown from https://example.com",
                    ...(planMode
                      ? [
                          "Find the authentication function and show me how it works",
                          "Search the codebase for API routes and read the main handler",
                        ]
                      : []),
                  ].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => {
                        setInput(q);
                        setTimeout(() => inputRef.current?.focus(), 50);
                      }}
                      className="rounded-full border px-3 py-1.5 text-xs text-gray-500 transition-colors hover:bg-gray-50 hover:text-gray-700"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Messages */}
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={msg.role === "user" ? "flex justify-end" : ""}
            >
              <div
                className={`max-w-[92%] ${
                  msg.role === "user"
                    ? "rounded-2xl rounded-br-sm bg-gray-900 px-3 py-2 text-sm text-white"
                    : "rounded-2xl rounded-bl-sm border bg-gray-50 px-3 py-2"
                }`}
              >
                {/* Assistant label */}
                {msg.role === "assistant" && (
                  <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-gray-400">
                    {msg.isStreaming
                      ? "Streaming..."
                      : msg.error
                      ? "Error"
                      : "Assistant"}
                    {msg.toolUsed && !msg.isStreaming && (
                      <span className="ml-2 normal-case tracking-normal text-sky-600">
                        → {msg.toolUsed}
                      </span>
                    )}
                  </div>
                )}

                {/* Content */}
                {msg.role === "assistant" ? (
                  msg.content ? (
                    <div className="prose prose-sm prose-gray max-w-none text-sm">
                      <ReactMarkdown>{msg.content}</ReactMarkdown>
                    </div>
                  ) : msg.isStreaming ? (
                    <Loader2 size={16} className="animate-spin text-gray-400" />
                  ) : null
                ) : (
                  <span>{msg.content}</span>
                )}

                {/* Debug panel (only after streaming ends) */}
                {msg.role === "assistant" &&
                  msg.debugLog.length > 0 &&
                  !msg.isStreaming && <DebugPanel debugLog={msg.debugLog} />}
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      </main>

      {/* ── Input Bar ──────────────────────────────────────────── */}
      <div className="shrink-0 border-t bg-white px-4 py-3">
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <Textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleChatKeyDown}
            placeholder={
              connStatus === "connected"
                ? "Type a message... (Enter to send, Shift+Enter for newline)"
                : "Connect to Ollama first..."
            }
            disabled={connStatus !== "connected" || loading}
            className="min-h-[38px] max-h-[120px] resize-none text-sm"
            rows={1}
          />
          <Button
            size="sm"
            onClick={handleSend}
            disabled={
              !input.trim() || !selectedModel || loading || connStatus !== "connected"
            }
          >
            {loading ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Send size={15} />
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}