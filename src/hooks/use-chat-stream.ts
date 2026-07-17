import { useState, useCallback } from 'react';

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
} | null;

interface UseChatStreamOptions {
  baseUrl?: string;
  model: string;
  mode: 'react' | 'plan';
}

export function useChatStream({ 
  baseUrl = "http://localhost:11434", 
  model, 
  mode 
}: UseChatStreamOptions) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [mediationRequest, setMediationRequest] = useState<MediationRequest>(null);
  
  // Initial clean state for the pipeline visualizer
  const [pipelineState, setPipelineState] = useState<PipelineState>({
    currentPhase: 'planner',
    phases: {
      planner: { status: 'pending', tokens: 0 },
      executor: { status: 'pending', tokens: 0, tools: [] },
      synthesizer: { status: 'pending', tokens: 0 }
    }
  });

  const sendMessage = useCallback(async (text: string) => {
    if (!text.trim()) return;

    // Optimistically add user message to the chat
    const userMessage: Message = { role: 'user', content: text };
    setMessages(prev => [...prev, userMessage]);
    setIsStreaming(true);

    try {
      // 1. Send the POST request to the backend with the required payload structure
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          baseUrl,
          model,
          mode,
          // In a real app, you might send the full conversation history. 
          // For now, per requirements, we send the single user interaction.
          messages: [userMessage] 
        })
      });

      if (!response.ok) {
        throw new Error(`API error: ${response.statusText}`);
      }

      if (!response.body) {
        throw new Error("No response body returned from server");
      }

      // 2. Consume the Server-Sent Events (SSE) Stream
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      
      let done = false;
      
      while (!done) {
        const { value, done: readerDone } = await reader.read();
        done = readerDone;
        
        if (value) {
          const chunk = decoder.decode(value, { stream: true });
          const lines = chunk.split('\n');

          for (const line of lines) {
            if (!line.trim()) continue;
            
            // Standard SSE format begins with "data: "
            if (line.startsWith('data: ')) {
              try {
                const data = JSON.parse(line.slice(6));
                
                // Handle various types of SSE events emitted by the backend pipeline
                switch (data.type) {
                  case 'message':
                    // Append a new assistant/system message
                    setMessages(prev => [...prev, data.message]);
                    break;
                  case 'pipeline_update':
                    // Update the visualizer phases (Planner -> Executor -> Synthesizer)
                    setPipelineState(data.state);
                    break;
                  case 'mediation_request':
                    // Trigger the HITL Modal
                    setMediationRequest(data.request);
                    break;
                  case 'error':
                    throw new Error(data.error);
                  default:
                    console.warn("Unhandled SSE event type:", data.type);
                }
              } catch (err) {
                console.error("Failed to parse SSE event:", err, "Line:", line);
              }
            }
          }
        }
      }
    } catch (error) {
      console.error("Stream error:", error);
      setMessages(prev => [...prev, { 
        role: 'system', 
        content: `Error: ${error instanceof Error ? error.message : "Unknown error occurred"}`
      }]);
    } finally {
      setIsStreaming(false);
    }
  }, [baseUrl, model, mode]);

  /**
   * Used by the HITL MediationModal to resolve a blocked execution.
   */
  const resolveMediation = useCallback(async (action: 'approve' | 'deny', answer?: string) => {
    try {
      // Typically, you would send the approval back to a specific mediation endpoint 
      // or to the same /api/chat stream with an active session ID.
      // await fetch('/api/mediate', { 
      //   method: 'POST', 
      //   body: JSON.stringify({ action, answer }) 
      // });
      
      setMessages(prev => [...prev, {
        role: 'system',
        content: action === 'approve' ? 'Mediation Approved. Resuming pipeline...' : 'Mediation Denied. Pipeline halted.'
      }]);
    } finally {
      // Clear the modal
      setMediationRequest(null);
    }
  }, []);

  return {
    messages,
    pipelineState,
    mediationRequest,
    isStreaming,
    sendMessage,
    resolveMediation
  };
}
