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
  apiBaseUrl?: string;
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
  
  // Node.js Response body is an AsyncIterable or ReadableStream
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
          // ignore parse errors for incomplete chunks
        }
      }
    }
  }
}

export function useChatStreamTui({
  baseUrl = "http://localhost:11434",
  apiBaseUrl = "http://localhost:3000",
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

  const consumeResumeStream = useCallback(async (resumeUrl: string) => {
    try {
      // Ensure the resume URL is absolute for Node.js fetch
      const fullUrl = resumeUrl.startsWith('http') ? resumeUrl : `${apiBaseUrl}${resumeUrl}`;
      const res = await fetch(fullUrl, { method: 'GET' });
      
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
      setMessages(prev => [...prev, {
        role: 'system',
        content: `⚠️ Resume error: ${err instanceof Error ? err.message : 'Unknown error'}`,
      }]);
      setIsStreaming(false);
    }
  }, [appendToken, apiBaseUrl]);

  const sendMessage = useCallback(async (text: string) => {
    if (!text.trim()) return;

    const userMessage: Message = { role: 'user', content: text };
    setMessages(prev => [...prev, userMessage]);
    setIsStreaming(true);

    try {
      const response = await fetch(`${apiBaseUrl}/api/chat`, {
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
            setPipelineState(prev => ({
              ...prev,
              currentPhase: data.phase || prev.currentPhase,
            }));
            break;

          case 'suspension_active': {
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
            break;
          }

          case 'done':
            setIsStreaming(false);
            break;

          case 'error':
            throw new Error(data.error);
        }
      });
    } catch (error) {
      setMessages(prev => [...prev, {
        role: 'system',
        content: `Error: ${error instanceof Error ? error.message : "Unknown error"}`,
      }]);
      setIsStreaming(false);
    }
  }, [baseUrl, apiBaseUrl, model, mode, appendToken]);

  const resolveMediation = useCallback(async (action: 'approve' | 'deny', answer?: string) => {
    const med = mediationRef.current;
    if (!med?.mediationId) return;

    const { mediationId, payloadHash, resumeUrl } = med;
    setMediationRequest(null);
    mediationRef.current = null;

    setMessages(prev => [...prev, {
      role: 'system',
      content: action === 'approve'
        ? `✅ Authorization sent (ID: ${mediationId.slice(0, 8)}...). Reconnecting pipeline...`
        : `🛑 Denial sent (ID: ${mediationId.slice(0, 8)}...). Halting pipeline.`,
    }]);

    try {
      const res = await fetch(`${apiBaseUrl}/api/mediate`, {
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
      await consumeResumeStream(serverResumeUrl || resumeUrl || `/api/resume/${mediationId}`);
    } catch (err) {
      setIsStreaming(false);
    }
  }, [consumeResumeStream, apiBaseUrl]);

  return {
    messages,
    pipelineState,
    mediationRequest,
    isStreaming,
    sendMessage,
    resolveMediation,
  };
}
