import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import TextInput from 'ink-text-input';

interface Props {
  onSubmit: (value: string) => void;
  isStreaming: boolean;
}

export function InputPrompt({ onSubmit, isStreaming }: Props) {
  const [input, setInput] = useState('');

  useInput((inputChar, key) => {
    if (key.return) {
      if (input.trim() && !isStreaming) {
        onSubmit(input.trim());
        setInput('');
      }
    }
  });

  return (
    <Box borderStyle="single" borderBottom={false} borderLeft={false} borderRight={false} borderColor="gray" paddingX={1} paddingTop={1}>
      <Text bold color={isStreaming ? 'gray' : 'cyan'}>
        {isStreaming ? 'Wait... ' : 'Prompt > '}
      </Text>
      {isStreaming ? (
        <Text color="gray" italic>(Pipeline executing...)</Text>
      ) : (
        <TextInput 
          value={input}
          onChange={setInput}
          placeholder="Ask the agent to perform a task... (e.g. /model llama3:8b)"
        />
      )}
    </Box>
  );
}
