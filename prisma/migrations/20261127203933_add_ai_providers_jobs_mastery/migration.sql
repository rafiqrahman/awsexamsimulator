-- CreateTable
CREATE TABLE "VaultConfig" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "kdf" TEXT NOT NULL DEFAULT 'scrypt',
    "kdfParamsJson" TEXT NOT NULL,
    "saltHex" TEXT NOT NULL,
    "verifierCiphertextJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ProviderCredential" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL,
    "encryptedPayloadJson" TEXT NOT NULL,
    "keySuffix" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'saved',
    "lastTestedAt" DATETIME,
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ProviderModelCache" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "description" TEXT,
    "support" TEXT NOT NULL DEFAULT 'listed',
    "supportedMethodsJson" TEXT NOT NULL DEFAULT '[]',
    "inputTokenLimit" INTEGER,
    "outputTokenLimit" INTEGER,
    "metadataJson" TEXT NOT NULL DEFAULT '{}',
    "retrievedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "testedAt" DATETIME,
    "testedOk" BOOLEAN,
    "testedDetails" TEXT,
    "isStale" BOOLEAN NOT NULL DEFAULT false
);

-- CreateTable
CREATE TABLE "RoleModelAssignment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "role" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "parametersJson" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ModelPriceCatalog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "inputPerMillionUsd" REAL NOT NULL,
    "outputPerMillionUsd" REAL NOT NULL,
    "sourceUrl" TEXT,
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isEstimate" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT
);

-- CreateTable
CREATE TABLE "GenerationJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "idempotencyKey" TEXT NOT NULL,
    "configJson" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "requestedCount" INTEGER NOT NULL,
    "generatedCount" INTEGER NOT NULL DEFAULT 0,
    "validCount" INTEGER NOT NULL DEFAULT 0,
    "checkedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxRetries" INTEGER NOT NULL DEFAULT 3,
    "leaseUntil" DATETIME,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "finishedAt" DATETIME
);

-- CreateTable
CREATE TABLE "GenerationJobItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT NOT NULL,
    "itemIndex" INTEGER NOT NULL,
    "domainId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "questionType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "sanitizedResultJson" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "draftQuestionId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "GenerationJobItem_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "GenerationJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LlmCallAudit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT,
    "provider" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "cachedInputTokens" INTEGER,
    "estimatedCostUsd" REAL,
    "pricingAvailable" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL,
    "errorCode" TEXT,
    "elapsedMs" INTEGER NOT NULL,
    "requestId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LlmCallAudit_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "GenerationJob" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LearningMastery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "correct" INTEGER NOT NULL DEFAULT 0,
    "firstAttemptTotal" INTEGER NOT NULL DEFAULT 0,
    "firstAttemptCorrect" INTEGER NOT NULL DEFAULT 0,
    "lastAttemptAt" DATETIME,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "ProviderCredential_provider_key" ON "ProviderCredential"("provider");

-- CreateIndex
CREATE INDEX "ProviderModelCache_provider_support_idx" ON "ProviderModelCache"("provider", "support");

-- CreateIndex
CREATE UNIQUE INDEX "ProviderModelCache_provider_modelId_key" ON "ProviderModelCache"("provider", "modelId");

-- CreateIndex
CREATE UNIQUE INDEX "RoleModelAssignment_role_key" ON "RoleModelAssignment"("role");

-- CreateIndex
CREATE UNIQUE INDEX "ModelPriceCatalog_provider_modelId_key" ON "ModelPriceCatalog"("provider", "modelId");

-- CreateIndex
CREATE UNIQUE INDEX "GenerationJob_idempotencyKey_key" ON "GenerationJob"("idempotencyKey");

-- CreateIndex
CREATE INDEX "GenerationJob_status_leaseUntil_idx" ON "GenerationJob"("status", "leaseUntil");

-- CreateIndex
CREATE INDEX "GenerationJobItem_jobId_status_idx" ON "GenerationJobItem"("jobId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "GenerationJobItem_jobId_itemIndex_key" ON "GenerationJobItem"("jobId", "itemIndex");

-- CreateIndex
CREATE INDEX "LlmCallAudit_provider_modelId_createdAt_idx" ON "LlmCallAudit"("provider", "modelId", "createdAt");

-- CreateIndex
CREATE INDEX "LlmCallAudit_jobId_idx" ON "LlmCallAudit"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "LearningMastery_key_key" ON "LearningMastery"("key");

-- CreateIndex
CREATE INDEX "LearningMastery_kind_idx" ON "LearningMastery"("kind");
