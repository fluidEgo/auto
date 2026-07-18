-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "balance" REAL NOT NULL,
    "riskScore" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "toolName" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "idempotencyKey" TEXT,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "MediationLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "mediationId" TEXT NOT NULL,
    "toolName" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "answer" TEXT,
    "amountUsd" REAL,
    "riskScore" INTEGER,
    "resolvedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "MediationLog_mediationId_key" ON "MediationLog"("mediationId");
