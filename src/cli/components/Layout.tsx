import React, { useState } from 'react';
import { Box, Text } from 'ink';
import { useChatStreamTui } from '../hooks/useChatStreamTui.js';
import { PipelineVisualizer } from './PipelineVisualizer.js';
import { MediationOverlay } from './MediationOverlay.js';
import { InputPrompt } from './InputPrompt.js';

export function Layout() {
  const [selectedModel, setSelectedModel] = useState("qwen2.5-coder:7b");
  const [pipelineMode, setPipelineMode] = useState<'react' | 'plan'>('react');
  
  const {
    messages,
    pipelineState,
    mediationRequest,
    isStreaming,
    sendMessage,
    resolveMediation
  } = useChatStreamTui({
    model: selectedModel,
    mode: pipelineMode
  });

  // Handle global commands like /clear, /model
  const handleCommand = (text: string) => {
    // Basic command handling
    if (text === '/clear' || text === '/c') {
      // Hard reload not possible in Node.js easily, we'd clear state but the hook doesn't expose it yet.
      // For now just exit or implement clear. We can ignore for MVP or just console.clear()
      console.clear();
      return;
    }
    
    // Default to sending message
    sendMessage(text);
  };

  return (
    <Box flexDirection="column" width="100%" height={process.stdout.rows - 1 || 40} borderStyle="round" borderColor="blue">
      {/* Top Header */}
      <Box borderStyle="single" borderTop={false} borderLeft={false} borderRight={false} borderColor="blue" paddingX={1}>
        <Text bold color="cyan">Hermes Pipeline TUI</Text>
        <Box flexGrow={1} />
        <Text color="gray">Mode: {pipelineMode.toUpperCase()} | Model: {selectedModel}</Text>
      </Box>

      {/* Main Body */}
      <Box flexDirection="row" flexGrow={1}>
        {/* Left Sidebar - Pipeline Visualization */}
        <Box width={35} borderStyle="single" borderTop={false} borderBottom={false} borderLeft={false} borderColor="gray" flexDirection="column" paddingX={1}>
          <Text bold color="magenta" underline>PIPELINE STATUS</Text>
          <Box marginY={1} flexDirection="column">
            <PipelineVisualizer state={pipelineState} />
          </Box>
        </Box>

        {/* Right Chat Column */}
        <Box flexGrow={1} flexDirection="column" paddingX={2} paddingY={1}>
          {messages.length === 0 ? (
            <Box flexGrow={1} justifyContent="center" alignItems="center">
              <Text color="gray" italic>Start a conversation to trigger the pipeline.</Text>
            </Box>
          ) : (
            <Box flexGrow={1} flexDirection="column" justifyContent="flex-end">
              {messages.slice(-15).map((msg, idx) => (
                <Box key={idx} flexDirection="column" marginY={1}>
                  {msg.phase && (
                    <Text color="cyan" dimColor>[{msg.phase.toUpperCase()}]</Text>
                  )}
                  <Box 
                    backgroundColor={msg.role === 'user' ? 'blue' : undefined} 
                    paddingX={msg.role === 'user' ? 1 : 0}
                  >
                    <Text color={msg.role === 'user' ? 'white' : (msg.role === 'system' ? 'yellow' : 'white')}>
                      {msg.role === 'system' ? `* ${msg.content} *` : (msg.role === 'user' ? `> ${msg.content}` : msg.content)}
                    </Text>
                  </Box>
                </Box>
              ))}
            </Box>
          )}

          {isStreaming && (
            <Box marginY={1}>
              <Text color="yellowBright" bold>⚡ Processing pipeline...</Text>
            </Box>
          )}
        </Box>
      </Box>

      {/* HITL Mediation Overlay (If Active) */}
      {mediationRequest && (
        <MediationOverlay request={mediationRequest} onResolve={resolveMediation} />
      )}

      {/* Sticky Bottom Input Prompt */}
      {!mediationRequest && (
        <InputPrompt onSubmit={handleCommand} isStreaming={isStreaming} />
      )}
    </Box>
  );
}
