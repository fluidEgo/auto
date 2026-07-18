FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:20-alpine
WORKDIR /app
COPY --from=builder /app/package*.json ./
RUN npm ci --production
COPY --from=builder /app/dist/ ./dist/

ENV SAFE_MCP_STRICT=true
ENV NODE_ENV=production
# Run on port 8080 by default for Nitrostack
ENV PORT=8080

EXPOSE 8080

CMD ["node", "dist/index.js"]
