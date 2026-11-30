-- CreateTable
CREATE TABLE "AppConfig" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "examCode" TEXT NOT NULL DEFAULT 'SAA-C03',
    "guideRevision" TEXT NOT NULL DEFAULT '1.1',
    "schemaVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "firstRunCompleted" BOOLEAN NOT NULL DEFAULT false,
    "preferencesJson" TEXT NOT NULL DEFAULT '{}',
    "targetExamDate" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AwsExamBlueprint" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "examCode" TEXT NOT NULL,
    "guideRevision" TEXT NOT NULL,
    "publishedAt" TEXT NOT NULL,
    "retrievedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "guideUrl" TEXT NOT NULL,
    "weightsJson" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ExamDomainTask" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "blueprintId" TEXT NOT NULL,
    "domainId" TEXT NOT NULL,
    "domainTitle" TEXT NOT NULL,
    "domainWeight" INTEGER NOT NULL,
    "taskId" TEXT NOT NULL,
    "taskTitle" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    CONSTRAINT "ExamDomainTask_blueprintId_fkey" FOREIGN KEY ("blueprintId") REFERENCES "AwsExamBlueprint" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SourceDocument" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "publisher" TEXT NOT NULL DEFAULT 'AWS',
    "service" TEXT,
    "contentHash" TEXT,
    "snapshotText" TEXT,
    "licensingNotes" TEXT,
    "retrievedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedAt" DATETIME
);

-- CreateTable
CREATE TABLE "Question" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "externalKey" TEXT,
    "latestVersionId" TEXT,
    "isTestFixture" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "QuestionVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "questionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "examCode" TEXT NOT NULL DEFAULT 'SAA-C03',
    "guideRevision" TEXT NOT NULL DEFAULT '1.1',
    "domainId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "topicsJson" TEXT NOT NULL DEFAULT '[]',
    "awsServicesJson" TEXT NOT NULL DEFAULT '[]',
    "requirementTagsJson" TEXT NOT NULL DEFAULT '[]',
    "misconceptionTagsJson" TEXT NOT NULL DEFAULT '[]',
    "difficulty" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "stem" TEXT NOT NULL,
    "selectionCount" INTEGER NOT NULL DEFAULT 1,
    "optionsJson" TEXT NOT NULL,
    "correctOptionIdsJson" TEXT NOT NULL,
    "winningRationale" TEXT NOT NULL,
    "decidingRule" TEXT NOT NULL,
    "authoredByJson" TEXT NOT NULL DEFAULT '{"kind":"human"}',
    "promptVersion" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "isTestFixture" BOOLEAN NOT NULL DEFAULT false,
    "allowOptionShuffle" BOOLEAN NOT NULL DEFAULT true,
    "contentHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" DATETIME,
    "approvedAt" DATETIME,
    "lastVerifiedAt" DATETIME,
    CONSTRAINT "QuestionVersion_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "QuestionEvidence" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "questionVersionId" TEXT NOT NULL,
    "sourceDocumentId" TEXT,
    "sourceTitle" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "relevantFact" TEXT NOT NULL,
    "capturedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedAt" DATETIME,
    "verificationStatus" TEXT NOT NULL DEFAULT 'unverified',
    CONSTRAINT "QuestionEvidence_questionVersionId_fkey" FOREIGN KEY ("questionVersionId") REFERENCES "QuestionVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "QuestionEvidence_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "QuestionReview" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "questionVersionId" TEXT NOT NULL,
    "reviewerKind" TEXT NOT NULL,
    "reviewerProvider" TEXT,
    "reviewerModel" TEXT,
    "rubricResultsJson" TEXT NOT NULL DEFAULT '{}',
    "discrepanciesJson" TEXT NOT NULL DEFAULT '[]',
    "decision" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "QuestionReview_questionVersionId_fkey" FOREIGN KEY ("questionVersionId") REFERENCES "QuestionVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "QuestionIssue" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "questionId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "resolution" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" DATETIME,
    CONSTRAINT "QuestionIssue_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ExamSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "mode" TEXT NOT NULL,
    "examCode" TEXT NOT NULL DEFAULT 'SAA-C03',
    "guideRevision" TEXT NOT NULL DEFAULT '1.1',
    "blueprintSnapshotJson" TEXT NOT NULL,
    "seed" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'READY',
    "useTestFixtures" BOOLEAN NOT NULL DEFAULT false,
    "totalQuestions" INTEGER NOT NULL,
    "scoredCount" INTEGER NOT NULL,
    "pilotCount" INTEGER NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "startedAt" DATETIME,
    "deadlineAt" DATETIME,
    "submittedAt" DATETIME,
    "timeUsedSeconds" INTEGER,
    "scoringPolicyJson" TEXT NOT NULL,
    "configJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ExamSessionItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "questionVersionId" TEXT NOT NULL,
    "shuffledOptionIdsJson" TEXT NOT NULL,
    "isPilot" BOOLEAN NOT NULL DEFAULT false,
    "isCorrect" BOOLEAN,
    "gradedAt" DATETIME,
    CONSTRAINT "ExamSessionItem_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ExamSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExamSessionItem_questionVersionId_fkey" FOREIGN KEY ("questionVersionId") REFERENCES "QuestionVersion" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ExamAnswer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "sessionItemId" TEXT NOT NULL,
    "selectedOptionIdsJson" TEXT NOT NULL DEFAULT '[]',
    "isFlagged" BOOLEAN NOT NULL DEFAULT false,
    "changedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "flaggedAt" DATETIME,
    "answerRevision" INTEGER NOT NULL DEFAULT 0,
    "timeSpentSeconds" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "ExamAnswer_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ExamSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExamAnswer_sessionItemId_fkey" FOREIGN KEY ("sessionItemId") REFERENCES "ExamSessionItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ExamEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExamEvent_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ExamSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ExamResult" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "rawCorrectAll" INTEGER NOT NULL,
    "rawTotalAll" INTEGER NOT NULL,
    "rawPercentAll" REAL NOT NULL,
    "simulatedScoredCorrect" INTEGER NOT NULL,
    "simulatedScoredTotal" INTEGER NOT NULL,
    "simulatedScoredPercent" REAL NOT NULL,
    "timeUsedSeconds" INTEGER NOT NULL,
    "timeRemainingSeconds" INTEGER NOT NULL,
    "avgSecondsPerQuestion" REAL NOT NULL,
    "flaggedCount" INTEGER NOT NULL,
    "unansweredCount" INTEGER NOT NULL,
    "domainBreakdownJson" TEXT NOT NULL,
    "taskBreakdownJson" TEXT NOT NULL,
    "typeBreakdownJson" TEXT NOT NULL,
    "readinessStatus" TEXT NOT NULL,
    "readinessNotes" TEXT NOT NULL,
    "gradingEngineVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "computedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExamResult_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ExamSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudyAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "questionVersionId" TEXT NOT NULL,
    "selectedOptionIdsJson" TEXT NOT NULL,
    "isCorrect" BOOLEAN NOT NULL,
    "confidence" INTEGER,
    "timeSpentSeconds" INTEGER NOT NULL DEFAULT 0,
    "reasoningStageJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StudyAttempt_questionVersionId_fkey" FOREIGN KEY ("questionVersionId") REFERENCES "QuestionVersion" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "AwsExamBlueprint_examCode_guideRevision_key" ON "AwsExamBlueprint"("examCode", "guideRevision");

-- CreateIndex
CREATE INDEX "ExamDomainTask_domainId_taskId_idx" ON "ExamDomainTask"("domainId", "taskId");

-- CreateIndex
CREATE UNIQUE INDEX "ExamDomainTask_blueprintId_taskId_key" ON "ExamDomainTask"("blueprintId", "taskId");

-- CreateIndex
CREATE UNIQUE INDEX "SourceDocument_url_key" ON "SourceDocument"("url");

-- CreateIndex
CREATE UNIQUE INDEX "Question_externalKey_key" ON "Question"("externalKey");

-- CreateIndex
CREATE INDEX "Question_isTestFixture_idx" ON "Question"("isTestFixture");

-- CreateIndex
CREATE INDEX "QuestionVersion_status_domainId_taskId_difficulty_idx" ON "QuestionVersion"("status", "domainId", "taskId", "difficulty");

-- CreateIndex
CREATE INDEX "QuestionVersion_status_isTestFixture_domainId_idx" ON "QuestionVersion"("status", "isTestFixture", "domainId");

-- CreateIndex
CREATE INDEX "QuestionVersion_contentHash_idx" ON "QuestionVersion"("contentHash");

-- CreateIndex
CREATE UNIQUE INDEX "QuestionVersion_questionId_version_key" ON "QuestionVersion"("questionId", "version");

-- CreateIndex
CREATE INDEX "QuestionEvidence_questionVersionId_idx" ON "QuestionEvidence"("questionVersionId");

-- CreateIndex
CREATE INDEX "QuestionReview_questionVersionId_idx" ON "QuestionReview"("questionVersionId");

-- CreateIndex
CREATE INDEX "QuestionIssue_questionId_status_idx" ON "QuestionIssue"("questionId", "status");

-- CreateIndex
CREATE INDEX "ExamSession_status_deadlineAt_idx" ON "ExamSession"("status", "deadlineAt");

-- CreateIndex
CREATE INDEX "ExamSession_createdAt_idx" ON "ExamSession"("createdAt");

-- CreateIndex
CREATE INDEX "ExamSessionItem_sessionId_idx" ON "ExamSessionItem"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "ExamSessionItem_sessionId_position_key" ON "ExamSessionItem"("sessionId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ExamSessionItem_sessionId_questionVersionId_key" ON "ExamSessionItem"("sessionId", "questionVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "ExamAnswer_sessionItemId_key" ON "ExamAnswer"("sessionItemId");

-- CreateIndex
CREATE INDEX "ExamAnswer_sessionId_idx" ON "ExamAnswer"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "ExamAnswer_sessionId_sessionItemId_key" ON "ExamAnswer"("sessionId", "sessionItemId");

-- CreateIndex
CREATE INDEX "ExamEvent_sessionId_createdAt_idx" ON "ExamEvent"("sessionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExamResult_sessionId_key" ON "ExamResult"("sessionId");

-- CreateIndex
CREATE INDEX "StudyAttempt_questionVersionId_createdAt_idx" ON "StudyAttempt"("questionVersionId", "createdAt");
