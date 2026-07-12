"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Send,
  Bot,
  User,
  Settings,
  ChevronRight,
  ChevronDown,
  Zap,
  Search,
  Calculator,
  Cloud,
  Info,
  X,
  Loader2,
  Copy,
  Check,
  Trash2,
  MessageSquare,
  Cpu,
  Globe,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

// ─── Types ───────────────────────────────────────────────────────────────────

interface PipelineStep {
  stage: string;
  label: string;
  icon: string;
  detail?: string;
  timestamp: number;
  durationMs?: number;
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  steps?: PipelineStep[];
  toolUsed?: string | null;
  toolArgs?: Record<string, unknown> | null;
  toolResult?: unknown;
  error?: string;
  isStreaming?: boolean;
  model?: string;
}

interface ModelInfo {
  id: string;
  name: string;
  size?: string;
  tag?: string | null;
}

interface ServerStatus {
  status: string;
  ollamaAvailable: boolean;
  simulationMode: boolean;
  currentModel: string;
  models: ModelInfo[];
  tools: string[];
  architecture: string;
}

// ─── Model Picker Component ───────────────────────────────────────────────────

function ModelPicker({
  models,
  selectedModel,
  onSelectModel,
  ollamaAvailable,
}: {
  models: ModelInfo[];
  selectedModel: string;
  onSelectModel: (model: string) => void;
  ollamaAvailable: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const selected = models.find((m) => m.id === selectedModel);
  const displayName = selected
    ? selected.name.replace(/:/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
    : selectedModel;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 text-xs bg-muted/50 hover:bg-muted/80 border border-border/60 rounded-lg px-2.5 py-1.5 transition-colors"
      >
        <Cpu className="w-3 h-3 text-muted-foreground" />
        <span className="max-w-[120px] sm:max-w-[180px] truncate font-medium">{displayName}</span>
        <ChevronDown className={`w-3 h-3 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.95 }}
            transition={{ duration: 0.15 }}
            className="absolute top-full left-0 mt-1.5 w-64 bg-popover border border-border rounded-xl shadow-lg z-50 overflow-hidden"
          >
            <div className="px-3 py-2 border-b border-border/60">
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                {ollamaAvailable ? "Ollama Models" : "Available Models (Simulation)"}
              </p>
            </div>
            <div className="max-h-64 overflow-y-auto p-1">
              {models.map((model) => {
                const isActive = model.id === selectedModel;
                const name = model.name.replace(/:/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
                return (
                  <button
                    key={model.id}
                    onClick={() => {
                      onSelectModel(model.id);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left transition-colors text-xs ${
                      isActive
                        ? "bg-primary text-primary-foreground"
                        : "hover:bg-muted/60"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Cpu className={`w-3.5 h-3.5 shrink-0 ${isActive ? "text-primary-foreground/80" : "text-muted-foreground"}`} />
                      <div className="min-w-0">
                        <p className="font-medium truncate">{name}</p>
                        <p className={`text-[10px] ${isActive ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                          {model.id}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {model.size && (
                        <span className={`text-[10px] ${isActive ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                          {model.size}
                        </span>
                      )}
                      {model.tag === "recommended" && (
                        <Badge
                          variant="secondary"
                          className={`text-[9px] px-1.5 py-0 h-4 ${
                            isActive ? "bg-primary-foreground/20 text-primary-foreground" : ""
                          }`}
                        >
                          Default
                        </Badge>
                      )}
                      {isActive && (
                        <Check className="w-3.5 h-3.5" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            {!ollamaAvailable && (
              <div className="px-3 py-2 border-t border-border/60">
                <p className="text-[10px] text-amber-600 dark:text-amber-400">
                  Ollama offline — models are simulated. Connect Ollama to use live inference.
                </p>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── Pipeline Step Badge Component ────────────────────────────────────────────

function PipelineSteps({ steps }: { steps: PipelineStep[] }) {
  if (!steps || steps.length === 0) return null;

  return (
    <div className="mb-3">
      <div className="flex items-center flex-wrap gap-1.5">
        {steps.map((step, i) => (
          <React.Fragment key={`${step.stage}-${i}-${step.timestamp}`}>
            <TooltipProvider delayDuration={300}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <motion.div
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.3, delay: i * 0.05 }}
                    className="flex items-center gap-1.5"
                  >
                    <Badge
                      variant="outline"
                      className={`
                        text-xs py-0.5 px-2 border font-mono select-none
                        ${step.stage === "error" ? "border-red-500/50 bg-red-500/10 text-red-400" : ""}
                        ${step.stage === "done" ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400" : ""}
                        ${step.stage === "routing" ? "border-amber-500/50 bg-amber-500/10 text-amber-400" : ""}
                        ${step.stage === "extracting" ? "border-blue-400/50 bg-blue-400/10 text-blue-400" : ""}
                        ${step.stage === "executing" ? "border-purple-400/50 bg-purple-400/10 text-purple-400" : ""}
                        ${step.stage === "synthesizing" ? "border-cyan-400/50 bg-cyan-400/10 text-cyan-400" : ""}
                        ${step.stage === "direct" ? "border-slate-400/50 bg-slate-400/10 text-slate-400" : ""}
                      `}
                    >
                      <span className="text-[10px]">{step.icon}</span>
                      <span>{step.label}</span>
                      {step.durationMs != null && step.durationMs > 0 && (
                        <span className="text-[10px] opacity-60 ml-1">{step.durationMs}ms</span>
                      )}
                    </Badge>
                  </motion.div>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-xs text-xs">
                  {step.detail || step.label}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            {i < steps.length - 1 && (
              <ChevronRight className="w-3 h-3 text-muted-foreground/40 shrink-0" />
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

// ─── Tool Call Card (expanded view) ──────────────────────────────────────────

function ToolCallCard({
  toolUsed,
  toolArgs,
  toolResult,
  modelUsed,
}: {
  toolUsed: string;
  toolArgs: Record<string, unknown> | null;
  toolResult: unknown;
  modelUsed?: string;
}) {
  const [expanded, setExpanded] = useState(false);

  const toolIcons: Record<string, React.ReactNode> = {
    get_weather: <Cloud className="w-4 h-4" />,
    search_knowledge_base: <Search className="w-4 h-4" />,
    calculate_math: <Calculator className="w-4 h-4" />,
  };

  return (
    <div className="my-2 rounded-lg border border-border/50 bg-muted/30 overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted/50 transition-colors text-left"
      >
        {toolIcons[toolUsed] || <Zap className="w-4 h-4" />}
        <span className="font-medium font-mono text-xs">{toolUsed}</span>
        <span className="text-muted-foreground text-xs">
          {toolArgs ? Object.entries(toolArgs).map(([k, v]) => `${k}="${v}"`).join(", ") : ""}
        </span>
        {modelUsed && (
          <Badge variant="outline" className="text-[10px] py-0 px-1.5 ml-auto mr-1 border-border/40 text-muted-foreground">
            {modelUsed}
          </Badge>
        )}
        <ChevronRight
          className={`w-3.5 h-3.5 text-muted-foreground transition-transform ${expanded ? "rotate-90" : ""}`}
        />
      </button>
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <Separator />
            <div className="px-3 py-2">
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1">Result</p>
              <pre className="text-xs font-mono text-foreground/80 bg-muted/50 rounded p-2 overflow-x-auto max-h-40 whitespace-pre-wrap">
                {JSON.stringify(toolResult, null, 2)}
              </pre>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── Message Bubble ───────────────────────────────────────────────────────────

function MessageBubble({
  message,
  onCopy,
}: {
  message: Message;
  onCopy: (text: string) => void;
}) {
  const isUser = message.role === "user";

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className={`flex gap-3 ${isUser ? "justify-end" : ""}`}
    >
      {!isUser && (
        <div className="shrink-0 mt-0.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center shadow-sm">
            <Bot className="w-4 h-4 text-white" />
          </div>
        </div>
      )}

      <div className={`max-w-[85%] md:max-w-[75%] ${isUser ? "order-first" : ""}`}>
        {message.role === "assistant" && message.steps && message.steps.length > 0 && (
          <PipelineSteps steps={message.steps} />
        )}

        <div
          className={`
            rounded-2xl px-4 py-3 text-sm leading-relaxed
            ${isUser
              ? "bg-primary text-primary-foreground rounded-br-md"
              : "bg-card border border-border/60 rounded-bl-md"
            }
          `}
        >
          {message.isStreaming && !message.content ? (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span className="text-xs">Thinking...</span>
            </div>
          ) : (
            <div className="whitespace-pre-wrap break-words">
              {message.content}
              {message.isStreaming && (
                <span className="inline-block w-1.5 h-4 bg-foreground/60 ml-0.5 animate-pulse rounded-sm" />
              )}
            </div>
          )}
        </div>

        {!isUser && message.toolUsed && !message.isStreaming && (
          <ToolCallCard
            toolUsed={message.toolUsed}
            toolArgs={message.toolArgs}
            toolResult={message.toolResult}
            modelUsed={message.model}
          />
        )}

        {!isUser && !message.isStreaming && message.content && (
          <div className="flex items-center gap-1 mt-1 ml-1">
            <button
              onClick={() => onCopy(message.content)}
              className="text-muted-foreground/50 hover:text-muted-foreground transition-colors p-1 rounded"
              title="Copy response"
            >
              <Copy className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {isUser && (
        <div className="shrink-0 mt-0.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-slate-600 to-slate-800 flex items-center justify-center shadow-sm">
            <User className="w-4 h-4 text-white" />
          </div>
        </div>
      )}
    </motion.div>
  );
}

// ─── Settings Panel ───────────────────────────────────────────────────────────

function SettingsPanel({
  status,
  currentModel,
  onClose,
}: {
  status: ServerStatus | null;
  currentModel: string;
  onClose: () => void;
}) {
  return (
    <motion.div
      initial={{ x: 320, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 320, opacity: 0 }}
      transition={{ type: "spring", damping: 25, stiffness: 250 }}
      className="absolute inset-y-0 right-0 w-80 bg-card border-l border-border/60 z-20 flex flex-col"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-border/60">
        <h2 className="font-semibold text-sm flex items-center gap-2">
          <Settings className="w-4 h-4" />
          Settings
        </h2>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
          <X className="w-4 h-4" />
        </Button>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-4 space-y-6">
          {/* Architecture */}
          <section>
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">
              Architecture
            </h3>
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm">
                <Cpu className="w-4 h-4 text-amber-500" />
                <span>Tool-RAG Pipeline</span>
              </div>
              <div className="text-xs text-muted-foreground bg-muted/50 rounded-lg p-3 font-mono space-y-1">
                <p>Route → Extract → Execute → Synthesize</p>
                <p className="text-muted-foreground/70">JIT schema injection per tool</p>
                <p className="text-muted-foreground/70">Minimal prompts (&lt;100 tokens each)</p>
              </div>
            </div>
          </section>

          <Separator />

          {/* Model */}
          <section>
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">
              Model
            </h3>
            <div className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Active Model</span>
                <code className="text-xs bg-muted/50 px-2 py-0.5 rounded">{currentModel}</code>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Inference</span>
                <div className="flex items-center gap-1.5">
                  <div className={`w-2 h-2 rounded-full ${status?.ollamaAvailable ? "bg-emerald-500" : "bg-amber-500"}`} />
                  <span className="text-xs">{status?.ollamaAvailable ? "Ollama Live" : "Simulation Mode"}</span>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Endpoint</span>
                <code className="text-xs bg-muted/50 px-2 py-0.5 rounded">localhost:11434</code>
              </div>
              <p className="text-[11px] text-muted-foreground/70 pt-1">
                Switch models mid-chat using the picker in the header. Each message uses the currently selected model across all 4 pipeline stages.
              </p>
            </div>
          </section>

          <Separator />

          {/* Available Models */}
          <section>
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">
              Available Models
            </h3>
            <div className="space-y-1.5">
              {status?.models.map((m) => {
                const isActive = m.id === currentModel;
                return (
                  <div
                    key={m.id}
                    className={`flex items-center justify-between p-2 rounded-lg transition-colors text-xs ${
                      isActive ? "bg-primary/10 border border-primary/20" : "bg-muted/30"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Cpu className={`w-3.5 h-3.5 ${isActive ? "text-primary" : "text-muted-foreground"}`} />
                      <span className="font-mono">{m.id}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {m.size && <span className="text-muted-foreground">{m.size}</span>}
                      {isActive && <Check className="w-3.5 h-3.5 text-primary" />}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <Separator />

          {/* Tools */}
          <section>
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">
              MCP Tools
            </h3>
            <div className="space-y-2">
              {[
                { name: "get_weather", icon: <Cloud className="w-3.5 h-3.5" />, desc: "Weather for a location" },
                { name: "search_knowledge_base", icon: <Search className="w-3.5 h-3.5" />, desc: "Search knowledge base" },
                { name: "calculate_math", icon: <Calculator className="w-3.5 h-3.5" />, desc: "Evaluate math expression" },
              ].map((tool) => (
                <div
                  key={tool.name}
                  className="flex items-center gap-3 p-2 rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors"
                >
                  <div className="text-muted-foreground">{tool.icon}</div>
                  <div>
                    <p className="text-xs font-mono font-medium">{tool.name}</p>
                    <p className="text-[11px] text-muted-foreground">{tool.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <Separator />

          {/* How it works */}
          <section>
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">
              How It Works
            </h3>
            <div className="text-xs text-muted-foreground space-y-2 leading-relaxed">
              <p>
                Instead of stuffing all tool schemas into one giant system prompt (which
                degrades 3B models), this agent uses <strong className="text-foreground">Tool-RAG</strong>:
              </p>
              <ol className="list-decimal list-inside space-y-1 pl-1">
                <li><strong className="text-foreground">Route</strong> — A micro-prompt classifies the intent</li>
                <li><strong className="text-foreground">Extract</strong> — Only the chosen tool&apos;s schema is injected</li>
                <li><strong className="text-foreground">Execute</strong> — Tool runs via MCP server</li>
                <li><strong className="text-foreground">Synthesize</strong> — Final LLM call generates the answer</li>
              </ol>
              <p>
                Each prompt stays under ~100 tokens, keeping the model sharp.
                If JSON extraction fails, a correction retry fires automatically.
              </p>
            </div>
          </section>
        </div>
      </ScrollArea>
    </motion.div>
  );
}

// ─── Main Page Component ──────────────────────────────────────────────────────

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [selectedModel, setSelectedModel] = useState("qwen2.5:3b");
  const [showSettings, setShowSettings] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Fetch server status (includes available models) on mount
  useEffect(() => {
    fetch("/api/chat")
      .then((r) => r.json())
      .then((data: ServerStatus) => {
        setStatus(data);
        if (data.currentModel) {
          setSelectedModel(data.currentModel);
        }
      })
      .catch(() => {});
  }, []);

  // Auto-scroll to bottom
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  // Handle copy
  const handleCopy = useCallback((text: string) => {
    navigator.clipboard.writeText(text);
  }, []);

  // Send message
  const handleSend = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;

    setInput("");
    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: trimmed,
    };

    const assistantId = crypto.randomUUID();
    const assistantMsg: Message = {
      id: assistantId,
      role: "assistant",
      content: "",
      steps: [],
      isStreaming: true,
      model: selectedModel,
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setIsLoading(true);

    try {
      abortRef.current = new AbortController();

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed, model: selectedModel }),
        signal: abortRef.current.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let currentSteps: PipelineStep[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.startsWith("event:") && !line.startsWith("data:")) continue;

          if (line.startsWith("event:")) {
            const eventType = line.slice(6).trim();
            const nextLine = lines[lines.indexOf(line) + 1];
            if (!nextLine?.startsWith("data:")) continue;
            const dataStr = nextLine.slice(5).trim();

            if (eventType === "step") {
              try {
                const step: PipelineStep = JSON.parse(dataStr);
                // Update steps in real-time — replace last step of same stage
                currentSteps = currentSteps.filter((s) => s.stage !== step.stage);
                currentSteps.push(step);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, steps: [...currentSteps] } : m
                  )
                );
              } catch {
                // skip
              }
            } else if (eventType === "token") {
              try {
                const { content } = JSON.parse(dataStr);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, content: m.content + content }
                      : m
                  )
                );
              } catch {
                // skip
              }
            } else if (eventType === "done") {
              try {
                const done = JSON.parse(dataStr);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? {
                          ...m,
                          content: done.response || m.content,
                          toolUsed: done.toolUsed,
                          toolArgs: done.toolArgs,
                          toolResult: done.toolResult,
                          steps: done.steps || currentSteps,
                          isStreaming: false,
                          error: done.error,
                          model: done.model || selectedModel,
                        }
                      : m
                  )
                );
              } catch {
                // skip
              }
            } else if (eventType === "error") {
              try {
                const { error } = JSON.parse(dataStr);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? {
                          ...m,
                          content: `Error: ${error}`,
                          isStreaming: false,
                          error,
                        }
                      : m
                  )
                );
              } catch {
                // skip
              }
            }
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: "Connection error. Please try again.",
                isStreaming: false,
                error: "Connection failed",
              }
            : m
        )
      );
    } finally {
      setIsLoading(false);
      abortRef.current = null;
    }
  }, [input, isLoading, selectedModel]);

  // Handle keyboard
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Clear chat
  const handleClear = () => {
    if (isLoading && abortRef.current) {
      abortRef.current.abort();
    }
    setMessages([]);
    setIsLoading(false);
  };

  const quickPrompts = [
    { text: "What's the weather in Tokyo?", icon: <Cloud className="w-3.5 h-3.5" /> },
    { text: "Calculate 2^10 + sqrt(144)", icon: <Calculator className="w-3.5 h-3.5" /> },
    { text: "Search for Tool-RAG architecture", icon: <Search className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="h-screen flex flex-col bg-background text-foreground overflow-hidden">
      {/* ─── Header ─────────────────────────────────────────────── */}
      <header className="shrink-0 border-b border-border/60 bg-card/80 backdrop-blur-sm z-10">
        <div className="flex items-center justify-between px-4 py-2.5">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center">
              <Zap className="w-4 h-4 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-semibold leading-tight">Agent Pipeline</h1>
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <span>Tool-RAG</span>
                <div className={`w-1.5 h-1.5 rounded-full ${status?.ollamaAvailable ? "bg-emerald-500" : "bg-amber-500"}`} />
                <span>{status?.ollamaAvailable ? "Live" : "Simulated"}</span>
              </div>
            </div>
          </div>

          {/* Center: Model Picker */}
          <div className="hidden sm:block absolute left-1/2 -translate-x-1/2">
            {status && (
              <ModelPicker
                models={status.models}
                selectedModel={selectedModel}
                onSelectModel={setSelectedModel}
                ollamaAvailable={status.ollamaAvailable}
              />
            )}
          </div>

          <div className="flex items-center gap-1">
            {/* Mobile model picker (icon only, tap to cycle) */}
            <div className="sm:hidden">
              {status && (
                <ModelPicker
                  models={status.models}
                  selectedModel={selectedModel}
                  onSelectModel={setSelectedModel}
                  ollamaAvailable={status.ollamaAvailable}
                />
              )}
            </div>
            {messages.length > 0 && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-foreground"
                      onClick={handleClear}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Clear chat</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-foreground"
                    onClick={() => setShowSettings(!showSettings)}
                  >
                    <Settings className="w-4 h-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Settings & Info</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        </div>
      </header>

      {/* ─── Main Area ──────────────────────────────────────────── */}
      <div className="flex-1 relative overflow-hidden">
        {/* Chat Messages */}
        <div className="absolute inset-0">
          <ScrollArea className="h-full">
            <div className="max-w-3xl mx-auto px-4 py-6 space-y-6">
              {/* Empty State */}
              {messages.length === 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5 }}
                  className="flex flex-col items-center justify-center min-h-[60vh] text-center"
                >
                  <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center mb-6 shadow-lg">
                    <Bot className="w-8 h-8 text-white" />
                  </div>
                  <h2 className="text-xl font-semibold mb-2">Tool-RAG Agent Pipeline</h2>
                  <p className="text-sm text-muted-foreground max-w-md mb-8">
                    Powered by a 4-step state machine architecture designed for small language models.
                    Each step uses minimal context to keep the model sharp.
                  </p>

                  {/* Pipeline visualization */}
                  <div className="flex items-center gap-2 mb-8 text-xs text-muted-foreground">
                    {[
                      { icon: "🤔", label: "Route" },
                      { icon: "🛠️", label: "Extract" },
                      { icon: "⚙️", label: "Execute" },
                      { icon: "✨", label: "Synthesize" },
                    ].map((step, i) => (
                      <React.Fragment key={step.label}>
                        <div className="flex items-center gap-1.5 bg-muted/50 rounded-full px-3 py-1.5">
                          <span>{step.icon}</span>
                          <span>{step.label}</span>
                        </div>
                        {i < 3 && <ChevronRight className="w-3 h-3 text-muted-foreground/40" />}
                      </React.Fragment>
                    ))}
                  </div>

                  {/* Quick prompts */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full max-w-lg">
                    {quickPrompts.map((qp) => (
                      <button
                        key={qp.text}
                        onClick={() => {
                          setInput(qp.text);
                          textareaRef.current?.focus();
                        }}
                        className="flex items-center gap-2 text-left text-xs bg-card border border-border/60 rounded-lg px-3 py-2.5 hover:bg-muted/50 hover:border-border transition-all group"
                      >
                        <span className="text-muted-foreground group-hover:text-foreground transition-colors">
                          {qp.icon}
                        </span>
                        <span className="text-muted-foreground group-hover:text-foreground transition-colors truncate">
                          {qp.text}
                        </span>
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}

              {/* Messages */}
              {messages.map((msg) => (
                <MessageBubble key={msg.id} message={msg} onCopy={handleCopy} />
              ))}
              <div ref={messagesEndRef} />
            </div>
          </ScrollArea>
        </div>

        {/* Settings Panel */}
        <AnimatePresence>
          {showSettings && (
            <SettingsPanel
              status={status}
              currentModel={selectedModel}
              onClose={() => setShowSettings(false)}
            />
          )}
        </AnimatePresence>
      </div>

      {/* ─── Input Area ─────────────────────────────────────────── */}
      <div className="shrink-0 border-t border-border/60 bg-card/80 backdrop-blur-sm">
        <div className="max-w-3xl mx-auto px-4 py-3">
          <div className="flex items-end gap-2">
            <div className="flex-1 relative">
              <Textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask about weather, search knowledge, or calculate math..."
                disabled={isLoading}
                className="min-h-[44px] max-h-[200px] resize-none rounded-xl border-border/60 bg-background pr-12 text-sm py-3"
                rows={1}
              />
              <Button
                size="icon"
                onClick={handleSend}
                disabled={!input.trim() || isLoading}
                className="absolute right-2 bottom-1.5 h-8 w-8 rounded-lg"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </Button>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground/60 mt-1.5 text-center">
            Tool-RAG Architecture · Route → Extract → Execute → Synthesize
            {status?.simulationMode && (
              <span className="ml-2 text-amber-500/80">
                · Simulation Mode
              </span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}