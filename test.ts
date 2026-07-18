import { runPipeline } from './src/lib/pipeline.js';
import { mcpClient } from './src/lib/mcp-client.js';

async function main() {
  await mcpClient.connect();
  // Wait a sec for connect
  await new Promise(r => setTimeout(r, 1000));

  const prompts = [
    "Transfer $200 to my savings account.",
    "Can you raise my credit limit please?",
    "Show me the transaction history for account 12345."
  ];

  for (const p of prompts) {
    console.log(`\n\n--- TESTING: ${p} ---`);
    const gen = runPipeline('http://localhost:11434', 'qwen2.5-coder:14b', p);
    let lastEvent;
    for await (const event of gen) {
      lastEvent = event;
      if (event.type === 'token') {
        process.stdout.write(event.token);
      }
    }
    console.log(`\n\nResult for ${p}:`, lastEvent?.result?.toolUsed, lastEvent?.result?.toolArgs);
  }
}
main();
