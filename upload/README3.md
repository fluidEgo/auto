# ⚡ NitroStack Safe MCP Server

> Protocol-level safety for enterprise AI. Strict idempotency keys and required client-side mediation ensure that even if an LLM hallucinates or loops, your deployment stays safe.

---

## Why Protocol-Level Safety

Application-level safety can be bypassed. Prompt injection, hallucination, and retry loops all find ways around runtime guards.

NitroStack enforces safety **inside the MCP server** — the one component the LLM must pass through and cannot override.

```
LLM Agent → MCP Protocol → NitroStack Server → Tool Executor
                                │
                    ┌───────────┼───────────┐
                    ↓           ↓           ↓
              Idempotency  Mediation  Loop Detection
              (UUID keys)  (Approve)  (Hash + cooldown)
```

---

## Three Safety Pillars

### Idempotency

Every write, delete, execute, and payment operation requires a UUID v4 key.

| Scenario | Result |
|----------|--------|
| New key, new args | Execute normally |
| Same key, same args | Return cached result |
| Same key, different args | Conflict error |
| Missing key | Rejected |

**Prevents** duplicate charges, duplicate records, duplicate emails — even under LLM retry loops.

### Mediation

State-changing operations are held until the client approves them. Your mediation handler is your policy engine.

```typescript
const handler = async (request) => {
  if (request.arguments.amount > 1000)
    return { decision: "denied", reason: "Requires CFO approval" };
  return { decision: "approved" };
};
```

### Loop Detection

SHA-256 argument hashing detects when the same tool is called with identical arguments 3+ times. Automatic cooldown blocks further calls.

```
Call 1–3: Same args → Allowed
Call 4:   Same args → Blocked (duplicate loop)
Call 5–6: Cooldown  → Blocked
```

---

## Quick Start

```bash
npm install
npm run build
npm start
```

### Connect to a client

```json
{
  "mcpServers": {
    "nitrostack-safe": {
      "command": "node",
      "args": ["/path/to/safe-mcp-server/dist/index.js"],
      "env": { "SAFE_MCP_STRICT": "true" }
    }
  }
}
```

Or use with the [NitroStack MCP Client](../safe-mcp-client/) for the full experience.

---

## Tools

| Tool | Type | Risk | Idempotency | Mediation |
|------|------|------|-------------|-----------|
| `db_query` | read | low | — | — |
| `db_write` | write | medium | Required | Required |
| `db_delete` | delete | high | Required | Required |
| `process_payment` | payment | critical | Required | Required |
| `audit_query` | read | low | — | — |
| `safety_stats` | read | low | — | — |

---

## Architecture

```
src/
├── index.ts                      Server entry point
├── types/safety.ts               Type definitions (190 lines)
├── middleware/
│   ├── safety-pipeline.ts        Orchestrator — runs all checks in sequence
│   ├── idempotency.ts            UUID key validation + replay detection
│   ├── mediation.ts              Client approval gating + policy handlers
│   ├── loop-detection.ts         SHA-256 hashing + rate limiting + cooldown
│   └── audit-logger.ts           Compliance logging + statistics
├── tools/tool-registry.ts        All tool definitions + safety metadata
├── utils/
│   ├── helpers.ts                Argument hashing + formatting
│   └── idempotency-store.ts      Pluggable key-value storage
└── __tests__/safety.test.ts      23 automated tests
```

### Pipeline Flow

```
Tool call enters pipeline
  → Loop Detection: Is this a repeated pattern? (SHA-256 hash check)
  → Idempotency: Has this key been used before? (replay or conflict?)
  → Mediation: Does policy require approval? (wait for client decision)
  → Execute: Run the tool
  → Audit: Log everything
  → Return: Result + safety metadata
```

If any stage fails, the pipeline short-circuits. The tool never executes.

---

## Testing

```bash
npm test                  # 23 unit tests
npm run test:demo         # 7 scenarios, automated
npm run test:scenarios    # 3 deep dives (idempotency, loops, mediation)
npm run test:manual       # Interactive REPL
```

### Test Coverage

| Suite | Tests | Validates |
|-------|-------|-----------|
| Idempotency | 5 | Key validation, replay, conflict, in-progress |
| Mediation | 4 | Approve, deny, timeout, no-handler |
| Loop Detection | 4 | Normal calls, duplicate loops, rate limits |
| Audit Logger | 2 | Logging, querying, stats |
| Pipeline | 5 | Full flow, replay, denial, missing key |
| Utilities | 3 | Hashing, summaries |

---

## Extending

### Add a tool

```typescript
export const sendEmail: SafeToolDefinition = {
  name: "send_email",
  description: "Send an email",
  inputSchema: z.object({
    idempotency_key: z.string().uuid(),
    to: z.string().email(),
    subject: z.string(),
    body: z.string(),
  }),
  safetyMetadata: {
    operationType: "execute",
    riskLevel: "medium",
    requiresMediation: true,
    requiresIdempotency: true,
    maxRetries: 0,
    timeoutSeconds: 300,
    rateLimitPerMinute: 10,
  },
  executor: async (args) => {
    return { success: true, messageId: "msg-123" };
  },
};
```

### Production idempotency store

Replace `InMemoryIdempotencyStore` with Redis, PostgreSQL, or DynamoDB:

```typescript
class RedisIdempotencyStore implements IIdempotencyStore {
  async get(key: string) {
    const data = await this.redis.get(`idem:${key}`);
    return data ? JSON.parse(data) : null;
  }

  async set(record: IdempotencyRecord) {
    await this.redis.setex(
      `idem:${record.key}`,
      record.ttlSeconds,
      JSON.stringify(record)
    );
  }
}
```

### Custom mediation handler

```typescript
const policyHandler: MediationHandler = async (request) => {
  // Block admin writes
  if (request.arguments.collection === "admin")
    return { decision: "denied", reason: "Security policy" };

  // Block large payments
  if (request.operationType === "payment" && request.arguments.amount > 1000)
    return { decision: "denied", reason: "CFO approval required" };

  // Block deletes during audit
  if (request.operationType === "delete")
    return { decision: "denied", reason: "Audit period" };

  return { decision: "approved" };
};
```

---

## Audit Trail

Every operation is logged:

```json
{
  "id": "abc-123",
  "timestamp": "2026-07-12T10:30:00Z",
  "toolName": "process_payment",
  "operationType": "payment",
  "riskLevel": "critical",
  "arguments": { "amount": 99.99, "currency": "USD" },
  "idempotencyKey": "550e8400-...",
  "mediationDecision": "approved",
  "result": { "transaction_id": "TXN-ABC123" },
  "durationMs": 1250
}
```

Query the audit log with `audit_query` or the `safety_stats` tool.

---

## Docker

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --production
COPY dist/ ./dist/
ENV SAFE_MCP_STRICT=true
CMD ["node", "dist/index.js"]
```

---

## Configuration

| Environment Variable | Default | Description |
|---------------------|---------|-------------|
| `SAFE_MCP_STRICT` | `true` | Require mediation for all state-changing ops |

| Config | Default | Description |
|--------|---------|-------------|
| `idempotencyTtlSeconds` | 86400 (24h) | How long to cache idempotency records |
| `mediationTimeoutSeconds` | 300 (5min) | How long to wait for client approval |
| `loopDetection.maxCallsPerTool` | 10 | Max calls to one tool per window |
| `loopDetection.windowSeconds` | 300 | Sliding window for loop detection |
| `loopDetection.cooldownSeconds` | 60 | Cooldown after loop detected |
| `loopDetection.maxTotalCallsPerSession` | 50 | Total call budget per session |

---

## License

MIT
