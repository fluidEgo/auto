import React from 'react';
import { Box, Text } from 'ink';
import { PipelineState } from '../hooks/useChatStreamTui.js';

interface Props {
  state: PipelineState;
}

const getStatusColor = (status: string) => {
  switch (status) {
    case 'completed': return 'green';
    case 'active': return 'yellow';
    case 'pending':
    default: return 'gray';
  }
};

const getStatusIcon = (status: string) => {
  switch (status) {
    case 'completed': return '[✓]';
    case 'active': return '[⚙]';
    case 'pending':
    default: return '[ ]';
  }
};

export function PipelineVisualizer({ state }: Props) {
  const { phases } = state;

  return (
    <Box flexDirection="column">
      {/* Planner Phase */}
      <Box marginY={1} flexDirection="column">
        <Text color={getStatusColor(phases.planner.status)} bold>
          {getStatusIcon(phases.planner.status)} PLANNER
        </Text>
        <Box paddingLeft={4}>
          <Text color="gray">Tokens: {phases.planner.tokens}</Text>
        </Box>
      </Box>

      {/* Executor Phase */}
      <Box marginY={1} flexDirection="column">
        <Text color={getStatusColor(phases.executor.status)} bold>
          {getStatusIcon(phases.executor.status)} EXECUTOR
        </Text>
        <Box paddingLeft={4} flexDirection="column">
          <Text color="gray">Tokens: {phases.executor.tokens}</Text>
          {phases.executor.tools && phases.executor.tools.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              {phases.executor.tools.map((tool, idx) => (
                <Box key={idx} flexDirection="row">
                  <Text color={tool.status === 'success' ? 'green' : tool.status === 'failed' ? 'red' : 'yellow'}>
                    ↳ {tool.name}()
                  </Text>
                </Box>
              ))}
            </Box>
          )}
        </Box>
      </Box>

      {/* Synthesizer Phase */}
      <Box marginY={1} flexDirection="column">
        <Text color={getStatusColor(phases.synthesizer.status)} bold>
          {getStatusIcon(phases.synthesizer.status)} SYNTHESIZER
        </Text>
        <Box paddingLeft={4}>
          <Text color="gray">Tokens: {phases.synthesizer.tokens}</Text>
        </Box>
      </Box>
    </Box>
  );
}
