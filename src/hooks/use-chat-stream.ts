import { useState, useCallback, useRef } from 'react';

// Shared Types
export type Message = {
  role: 'user' | 'assistant' | 'system';
  content: string;
  phase?: string;
};

export type ToolCall = {
  name: string;
  args: Record<string, any>;
  status: 'success' | 'executing' | 'failed';
};

export type PipelinePhase = {
  status: 'pending' | 'active' | 'completed';
  tokens: number;
  tools?: ToolCall[];
};

export type PipelineState = {
  currentPhase: 'planner' | 'executor' | 'synthesizer';
  phases: {
    planner: PipelinePhase;
    executor: PipelinePhase;
    synthesizer: PipelinePhase;
  };
};

export type MediationRequest = {
  type: 'tool_approval' | 'clarification';
  tool?: string;
  risk?: 'low' | 'medium' | 'high';
  payload?: Record<string, any>;
  question?: string;
  mediationId?: string;
  payloadHash?: string;
  reason?: string;
  resumeUrl?: string;
  metadata?: {
    thresholdExceeded?: boolean;
    requiredClearance?: string;
  };
} | null;

interface UseChatStreamOptions {
  baseUrl?: string;
  model: string;
  mode: 'react' | 'plan';
}

/**
 * Consume an SSE stream, calling `onEvent` for each parsed event.
 * Returns when the stream closes.
 */
async function consumeSSE(
  response: Response,
  onEvent: (eventType: string, data: any) => void
): Promise<void> {
  if (!response.body) throw new Error("No response body");
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let currentEvent = 'message';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    for (const line of chunk.split('\n')) {
      if (!line.trim()) continue;
      if (line.startsWith('event: ')) {
        currentEvent = line.slice(7).trim();
      } else if (line.startsWith('data: ')) {
        try {
          const data = JSON.parse(line.slice(6));
          onEvent(currentEvent, data);
        } catch (err) {
          console.error("Failed to parse SSE event:", err, "Line:", line);
        }
      }
    }
  }
}

export function useChatStream({
  baseUrl = "http://localhost:11434",
  model,
  mode,
}: UseChatStreamOptions) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [mediationRequest, setMediationRequest] = useState<MediationRequest>(null);

  const [pipelineState, setPipelineState] = useState<PipelineState>({
    currentPhase: 'planner',
    phases: {
      planner: { status: 'pending', tokens: 0 },
      executor: { status: 'pending', tokens: 0, tools: [] },
      synthesizer: { status: 'pending', tokens: 0 },
    },
  });

  // Ref to the current mediation so resolveMediation closes over it stably
  const mediationRef = useRef<MediationRequest>(null);

  const appendToken = useCallback((content: string) => {
    setMessages(prev => {
      const msgs = [...prev];
      if (msgs.length > 0 && msgs[msgs.length - 1].role === 'assistant') {
        msgs[msgs.length - 1] = {
          ...msgs[msgs.length - 1],
          content: msgs[msgs.length - 1].content + content,
        };
      } else {
        msgs.push({ role: 'assistant', content });
      }
      return msgs;
    });
  }, []);

  /**
   * Consume a resume SSE stream after mediation is resolved.
   * Opens GET /api/resume/[mediationId] and processes events identically
   * to the primary stream.
   */
  const consumeResumeStream = useCallback(async (resumeUrl: string) => {
    try {
      const res = await fetch(resumeUrl, { method: 'GET' });
      if (!res.ok) throw new Error(`Resume stream error: ${res.statusText}`);

      await consumeSSE(res, (eventType, data) => {
        switch (eventType) {
          case 'resuming':
            setMessages(prev => [...prev, {
              role: 'system',
              content: `🔄 Pipeline resuming after ${data.action === 'approve' ? 'approval' : 'denial'}...`,
            }]);
            break;
          case 'token':
            appendToken(data.content);
            break;
          case 'done':
            setIsStreaming(false);
            setMediationRequest(null);
            mediationRef.current = null;
            break;
          case 'error':
            throw new Error(data.error);
        }
      });
    } catch (err) {
      console.error("Resume stream error:", err);
      setMessages(prev => [...prev, {
        role: 'system',
        content: `⚠️ Resume error: ${err instanceof Error ? err.message : 'Unknown error'}`,
      }]);
    } finally {
      setIsStreaming(false);
    }
  }, [appendToken]);

  const sendMessage = useCallback(async (text: string) => {
    if (!text.trim()) return;

    const userMessage: Message = { role: 'user', content: text };
    setMessages(prev => [...prev, userMessage]);
    setIsStreaming(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl, model, mode, message: text }),
      });

      if (!response.ok) throw new Error(`API error: ${response.statusText}`);

      await consumeSSE(response, (eventType, data) => {
        switch (eventType) {
          case 'token':
            appendToken(data.content);
            break;

          case 'debug':
            setPipelineState(prev => {
              const newState = { ...prev, phases: { ...prev.phases } };
              const step = data.step || '';
              
              if (step === 'routing' || step === 'extraction') {
                newState.currentPhase = 'planner';
                newState.phases.planner = { ...newState.phases.planner, status: 'active' };
              } else if (step.startsWith('react_iter_') || step === 'execution') {
                newState.currentPhase = 'executor';
                newState.phases.planner = { ...newState.phases.planner, status: 'completed' };
                newState.phases.executor = { ...newState.phases.executor, status: 'active' };
                
                if (data.parsed && Array.isArray(data.parsed)) {
                  const newTools = data.parsed.map((p: any) => ({
                    name: p.tool,
                    args: typeof p.args === 'string' ? JSON.parse(p.args) : p.args,
                    status: 'success'
                  }));
                  newState.phases.executor.tools = [...(newState.phases.executor.tools || []), ...newTools];
                } else if (step === 'execution' && data.userPrompt) {
                  const match = data.userPrompt.match(/^(\w+)\((.*)\)$/);
                  if (match) {
                    try {
                      newState.phases.executor.tools = [{
                        name: match[1],
                        args: JSON.parse(match[2]),
                        status: data.error ? 'failed' : 'success'
                      }];
                    } catch {}
                  }
                }
              } else if (step === 'react_direct' || step === 'synthesize') {
                newState.currentPhase = 'synthesizer';
                newState.phases.executor = { ...newState.phases.executor, status: 'completed' };
                newState.phases.synthesizer = { ...newState.phases.synthesizer, status: 'active' };
              }
              
              return newState;
            });
            break;

          case 'suspension_active': {
            // Stream is closing — set mediation state and wait for human input
            const med: MediationRequest = {
              type: 'tool_approval',
              risk: data.metadata?.requiredClearance === 'Level 2' ? 'high' : 'medium',
              tool: data.toolName ?? 'banking_operation',
              payload: data,
              reason: data.reason,
              metadata: data.metadata,
              mediationId: data.mediationId,
              payloadHash: data.payloadHash,
              resumeUrl: data.resumeUrl,
            };
            mediationRef.current = med;
            setMediationRequest(med);
            // isStreaming stays true until resume stream completes
            break;
          }

          case 'done':
            if (data.error) {
              setMessages(prev => [...prev, { role: 'system', content: `Error: ${data.error}` }]);
            }
            setPipelineState(prev => ({
              ...prev,
              currentPhase: 'synthesizer',
              phases: {
                ...prev.phases,
                executor: { ...prev.phases.executor, status: 'completed' },
                synthesizer: { ...prev.phases.synthesizer, status: 'completed' }
              }
            }));
            setIsStreaming(false);
            break;

          case 'error':
            throw new Error(data.error);

          default:
            console.warn("Unhandled SSE event:", eventType);
        }
      });
    } catch (error) {
      console.error("Stream error:", error);
      setMessages(prev => [...prev, {
        role: 'system',
        content: `Error: ${error instanceof Error ? error.message : "Unknown error"}`,
      }]);
      setIsStreaming(false);
    }
  }, [baseUrl, model, mode, appendToken]);

  /**
   * Resolve a suspended mediation:
   * 1. POST the decision to /api/mediate (with hash verification)
   * 2. On success, open GET /api/resume/[mediationId] to consume the continuation stream
   */
  const resolveMediation = useCallback(async (action: 'approve' | 'deny', answer?: string) => {
    const med = mediationRef.current;
    if (!med?.mediationId) return;

    const { mediationId, payloadHash, resumeUrl } = med;

    // Clear modal immediately for UX responsiveness
    setMediationRequest(null);
    mediationRef.current = null;

    setMessages(prev => [...prev, {
      role: 'system',
      content: action === 'approve'
        ? `✅ Authorization sent (ID: ${mediationId.slice(0, 8)}…). Reconnecting pipeline...`
        : `🛑 Denial sent (ID: ${mediationId.slice(0, 8)}…). Halting pipeline.`,
    }]);

    try {
      // FIX: Content-Type header (was missing in previous version)
      const res = await fetch('/api/mediate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, answer, mediationId, payloadHash }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({ error: 'Unknown error' }));
        setMessages(prev => [...prev, {
          role: 'system',
          content: `⚠️ Mediation failed: ${errBody.error}`,
        }]);
        setIsStreaming(false);
        return;
      }

      const { resumeUrl: serverResumeUrl } = await res.json();

      // Open a fresh SSE connection to consume the pipeline continuation
      await consumeResumeStream(serverResumeUrl || resumeUrl || `/api/resume/${mediationId}`);
    } catch (err) {
      console.error("resolveMediation error:", err);
      setIsStreaming(false);
    }
  }, [consumeResumeStream]);

  return {
    messages,
    pipelineState,
    mediationRequest,
    isStreaming,
    sendMessage,
    resolveMediation,
  };
}
