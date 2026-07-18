import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import TextInput from 'ink-text-input';
import { MediationRequest } from '../hooks/useChatStreamTui.js';

interface Props {
  request: MediationRequest;
  onResolve: (action: 'approve' | 'deny', answer?: string) => void;
}

export function MediationOverlay({ request, onResolve }: Props) {
  const [answer, setAnswer] = useState('');
  const isApproval = request.type === 'tool_approval';

  useInput((inputChar, key) => {
    // If it's a tool approval, handle Y/N globally if not typing in a box
    if (isApproval) {
      if (inputChar.toLowerCase() === 'y') {
        onResolve('approve');
      } else if (inputChar.toLowerCase() === 'n') {
        onResolve('deny');
      }
    } else {
      // Clarification question: wait for enter key
      if (key.return && answer.trim()) {
        onResolve('approve', answer.trim());
      }
    }
  });

  return (
    <Box 
      position="absolute" 
      top={2} 
      left={4} 
      width={70} 
      borderStyle="double" 
      borderColor={request.risk === 'high' ? 'red' : 'yellow'} 
      flexDirection="column"
      padding={1}
      backgroundColor="black"
    >
      <Box borderStyle="single" borderTop={false} borderLeft={false} borderRight={false} borderColor={request.risk === 'high' ? 'red' : 'yellow'} paddingBottom={1} marginBottom={1}>
        <Text bold color={request.risk === 'high' ? 'redBright' : 'yellowBright'}>
          {isApproval ? '⚠️ HUMAN AUTHORIZATION REQUIRED' : '❓ CLARIFICATION NEEDED'}
        </Text>
      </Box>

      {isApproval ? (
        <>
          <Box flexDirection="row" marginBottom={1}>
            <Text bold color="cyan">Tool: </Text>
            <Text>{request.tool}</Text>
          </Box>
          <Box flexDirection="row" marginBottom={1}>
            <Text bold color="cyan">Risk Level: </Text>
            <Text color={request.risk === 'high' ? 'red' : 'yellow'}>{request.risk?.toUpperCase()}</Text>
          </Box>
          
          <Text bold color="cyan" underline>Payload:</Text>
          <Box marginY={1} padding={1} borderStyle="single" borderColor="gray">
            <Text>{JSON.stringify(request.payload, null, 2)}</Text>
          </Box>
          
          {request.payloadHash && (
            <Box marginTop={1}>
              <Text color="green" dimColor>Integrity: {request.payloadHash.substring(0, 16)}...</Text>
            </Box>
          )}

          <Box marginTop={2} justifyContent="space-between">
            <Text bold color="red">[N] Deny & Halt</Text>
            <Text bold color="green">[Y] Approve & Execute</Text>
          </Box>
        </>
      ) : (
        <>
          <Text bold color="blueBright">Agent says:</Text>
          <Box marginY={1}>
            <Text italic>"{request.question}"</Text>
          </Box>

          <Box marginTop={2} flexDirection="row">
            <Text bold color="cyan">Answer: </Text>
            <TextInput value={answer} onChange={setAnswer} />
          </Box>
          <Box marginTop={1}>
            <Text color="gray" dimColor>(Press Enter to submit)</Text>
          </Box>
        </>
      )}
    </Box>
  );
}
