// @revo/github: GitHub App client, REST helpers (PRs, files, contents, checks,
// comments, reviews), webhook verification and payloads, comment rendering and
// PR gating rules. No database code. Owned by agent B.
export { GithubAppConfigSchema, githubAppConfigFromEnv, type GithubAppConfig } from './config';
export {
  RevoOctokit,
  createGithubApp,
  githubErrorStatus,
  isAppComment,
  isGithubRateLimit,
  repoRef,
  type AppIdentity,
  type GithubApp,
  type GithubClient,
  type InstallationToken,
  type InstallationTokenScope,
  type RepoRef,
} from './client';
export {
  MAX_CONTEXT_FILE_BYTES,
  compareCommits,
  getFileContent,
  getPullRequest,
  listPullRequestFiles,
  listPullRequestReviews,
  searchCodePaths,
  type ComparedFile,
  type PullRequestFile,
  type PullRequestInfo,
  type PullRequestReview,
} from './pulls';
export { getRepository, type RepositoryInfo } from './repos';
export {
  FAILED_TITLE,
  REVIEWING_TITLE,
  SUPERSEDED_TITLE,
  closedCheck,
  createCheckRun,
  failedCheck,
  resultCheck,
  reviewingCheck,
  skippedCheck,
  supersededCheck,
  updateCheckRun,
  type CheckPresentation,
  type SkipDetail,
} from './checks';
export {
  createInlineReview,
  findSummaryComment,
  listPostedFindingComments,
  upsertSummaryComment,
  type InlineComment,
} from './comments';
export {
  codeSpan,
  coversFinding,
  findingKey,
  findingKeyFromBody,
  findingMarker,
  inlineTarget,
  isInlineSeverity,
  renderInlineComment,
  safeText,
  suggestionBlock,
  type InlineFinding,
  type InlineTarget,
} from './inline';
export {
  failedErrorChecks,
  formatCost,
  formatDuration,
  formatLines,
  formatTokens,
  lineUrl,
  partialCoverage,
  renderCheckSummary,
  renderSummaryComment,
  type NotReviewedReason,
  type SummaryCheck,
  type SummaryFinding,
  type SummaryFixed,
  type SummaryInput,
} from './summary';
export {
  InstallationEventSchema,
  InstallationRepositoriesEventSchema,
  PullRequestEventSchema,
  PullRequestPayloadSchema,
  REVIEW_ACTIONS,
  accountType,
  createWebhookVerifier,
  deliveryIds,
  isReviewAction,
  type InstallationEvent,
  type InstallationRepositoriesEvent,
  type PullRequestEvent,
  type PullRequestPayload,
} from './webhooks';
export {
  listReviewThreads,
  reactionFeedback,
  resolveReviewThread,
  type ReactionContent,
  type ReactionFeedback,
  type ReviewThreadState,
} from './threads';
export { REEVALUATED_SKIP_REASONS, skipReasonFor, type GateInput } from './rules';
export {
  APP_EVENTS,
  APP_PERMISSIONS,
  buildAppManifest,
  convertManifestCode,
  credentialsEnvBlock,
  manifestFormAction,
  normaliseAppUrl,
  type AppManifest,
  type ManifestConversion,
} from './manifest';
