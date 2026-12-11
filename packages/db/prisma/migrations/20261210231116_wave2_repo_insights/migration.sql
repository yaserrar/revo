-- CreateEnum
CREATE TYPE "RuleSource" AS ENUM ('vote', 'github_vote', 'github_resolved', 'manual');

-- CreateEnum
CREATE TYPE "CheckMode" AS ENUM ('off', 'warning', 'error');

-- CreateEnum
CREATE TYPE "CheckStatus" AS ENUM ('pass', 'fail', 'not_applicable');

-- CreateEnum
CREATE TYPE "ScanKind" AS ENUM ('code', 'dependencies');

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('queued', 'running', 'done', 'failed');

-- CreateEnum
CREATE TYPE "DigestChannel" AS ENUM ('email', 'slack');

-- CreateEnum
CREATE TYPE "DigestKind" AS ENUM ('weekly', 'test');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('sent', 'failed');

-- AlterTable
ALTER TABLE "Finding" ADD COLUMN     "suppressedByRuleId" TEXT;

-- AlterTable
ALTER TABLE "PullRequest" ADD COLUMN     "additions" INTEGER,
ADD COLUMN     "changedFiles" INTEGER,
ADD COLUMN     "deletions" INTEGER,
ADD COLUMN     "firstHumanReviewAt" TIMESTAMP(3),
ADD COLUMN     "githubUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "humanReviewers" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "reviewsSyncedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "checksFailed" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "checksWarned" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "RepoRule" (
    "id" TEXT NOT NULL,
    "repoId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "category" TEXT,
    "pathGlob" TEXT,
    "titleKey" TEXT,
    "note" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "source" "RuleSource" NOT NULL,
    "sourceFindingId" TEXT,
    "sourcePullRequestId" TEXT,
    "sourceTitle" TEXT,
    "createdByUserId" TEXT,
    "createdByLogin" TEXT,
    "appliedCount" INTEGER NOT NULL DEFAULT 0,
    "editedAt" TIMESTAMP(3),
    "editedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RepoRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepoCheck" (
    "id" TEXT NOT NULL,
    "repoId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "mode" "CheckMode" NOT NULL DEFAULT 'warning',
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RepoCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewCheckResult" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "repoId" TEXT NOT NULL,
    "checkId" TEXT,
    "name" TEXT NOT NULL,
    "mode" "CheckMode" NOT NULL,
    "status" "CheckStatus" NOT NULL,
    "reason" TEXT NOT NULL,
    "file" TEXT,
    "line" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewCheckResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepoSnapshot" (
    "id" TEXT NOT NULL,
    "repoId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RepoSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepoScan" (
    "id" TEXT NOT NULL,
    "repoId" TEXT NOT NULL,
    "kind" "ScanKind" NOT NULL,
    "status" "ScanStatus" NOT NULL DEFAULT 'queued',
    "trigger" TEXT NOT NULL DEFAULT 'schedule',
    "headSha" TEXT,
    "defaultBranch" TEXT,
    "data" JSONB,
    "dataAt" TIMESTAMP(3),
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RepoScan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepoDigest" (
    "repoId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "channel" "DigestChannel" NOT NULL DEFAULT 'email',
    "recipients" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "slackWebhookEnc" TEXT,
    "slackWebhookHint" TEXT,
    "weekday" INTEGER NOT NULL DEFAULT 1,
    "lastSentAt" TIMESTAMP(3),
    "lastError" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RepoDigest_pkey" PRIMARY KEY ("repoId")
);

-- CreateTable
CREATE TABLE "DigestDelivery" (
    "id" TEXT NOT NULL,
    "repoId" TEXT NOT NULL,
    "kind" "DigestKind" NOT NULL,
    "week" TEXT NOT NULL,
    "channel" "DigestChannel" NOT NULL,
    "status" "DeliveryStatus" NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DigestDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RepoRule_repoId_enabled_idx" ON "RepoRule"("repoId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "RepoRule_repoId_sourceFindingId_key" ON "RepoRule"("repoId", "sourceFindingId");

-- CreateIndex
CREATE INDEX "RepoCheck_repoId_position_idx" ON "RepoCheck"("repoId", "position");

-- CreateIndex
CREATE INDEX "ReviewCheckResult_repoId_createdAt_idx" ON "ReviewCheckResult"("repoId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewCheckResult_reviewId_checkId_key" ON "ReviewCheckResult"("reviewId", "checkId");

-- CreateIndex
CREATE UNIQUE INDEX "RepoSnapshot_repoId_day_key" ON "RepoSnapshot"("repoId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "RepoScan_repoId_kind_key" ON "RepoScan"("repoId", "kind");

-- CreateIndex
CREATE INDEX "DigestDelivery_repoId_kind_week_idx" ON "DigestDelivery"("repoId", "kind", "week");

-- CreateIndex
CREATE INDEX "Finding_suppressedByRuleId_idx" ON "Finding"("suppressedByRuleId");

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_suppressedByRuleId_fkey" FOREIGN KEY ("suppressedByRuleId") REFERENCES "RepoRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoRule" ADD CONSTRAINT "RepoRule_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoRule" ADD CONSTRAINT "RepoRule_sourceFindingId_fkey" FOREIGN KEY ("sourceFindingId") REFERENCES "Finding"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoRule" ADD CONSTRAINT "RepoRule_sourcePullRequestId_fkey" FOREIGN KEY ("sourcePullRequestId") REFERENCES "PullRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoCheck" ADD CONSTRAINT "RepoCheck_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewCheckResult" ADD CONSTRAINT "ReviewCheckResult_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "Review"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewCheckResult" ADD CONSTRAINT "ReviewCheckResult_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewCheckResult" ADD CONSTRAINT "ReviewCheckResult_checkId_fkey" FOREIGN KEY ("checkId") REFERENCES "RepoCheck"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoSnapshot" ADD CONSTRAINT "RepoSnapshot_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoScan" ADD CONSTRAINT "RepoScan_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoDigest" ADD CONSTRAINT "RepoDigest_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigestDelivery" ADD CONSTRAINT "DigestDelivery_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

