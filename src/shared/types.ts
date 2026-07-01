export type PipelineStage =
  | 'idle'
  | 'preflight'
  | 'detecting'
  | 'generating'
  | 'reviewing'
  | 'awaiting-approval'
  | 'committing'
  | 'pushing'
  | 'creating-pr'
  | 'updating-jira'
  | 'completed'
  | 'failed'

export type PipelineStatus = 'idle' | 'running' | 'success' | 'error'

export type GitProvider = 'auto' | 'github' | 'gitlab' | 'bitbucket'

export interface AppConfig {
  cursorApiKey: string
  jiraBaseUrl: string
  jiraEmail: string
  jiraApiToken: string
  jiraProjectKey: string
  repoPath: string
  gitRemote: string
  gitDefaultBranch: string
  gitProvider: GitProvider
  githubToken: string
  gitlabToken: string
  gitlabBaseUrl: string
  bitbucketUsername: string
  bitbucketAppPassword: string
  autoRunPipeline: boolean
  pollIntervalMinutes: number
  jiraJql: string
  minimizeToTray: boolean
  startMinimized: boolean
  trayNotifications: boolean
  wireCiSecrets: boolean
  // Advanced — Agent
  agentModel: string
  maxReviewRetries: number
  customCodegenPrompt: string
  customReviewPrompt: string
  // Advanced — Pipeline
  dryRunMode: boolean
  requireApprovalBeforePush: boolean
  autoCreatePullRequest: boolean
  branchNameTemplate: string
  // Advanced — Filtering
  excludeIssueTypes: string
  minPriority: string
  // Advanced — Queue
  batchQueueEnabled: boolean
  maxQueueSize: number
  // Advanced — Webhook
  webhookEnabled: boolean
  webhookPort: number
  webhookSecret: string
  // Advanced — Scheduler
  cronEnabled: boolean
  cronExpression: string
  // Advanced — Notifications
  slackWebhookUrl: string
  discordWebhookUrl: string
  notifyOnSuccess: boolean
  notifyOnFailure: boolean
  // Essential robustness
  preflightChecksEnabled: boolean
  rollbackOnFailure: boolean
  enrichFromJiraComments: boolean
  smartTicketSort: boolean
  apiRetryAttempts: number
  setupComplete: boolean
  // Cloud backend
  backendEnabled: boolean
  backendUrl: string
  backendApiKey: string
  backendWorkerEnabled: boolean
  backendWorkerPollSeconds: number
  backendMachineId: string
  backendTenantId: string
  backendUseJwt: boolean
  approvalHeadlessTimeoutMinutes: number
  backendWorkerTags: string
  backendPreferLocalJobs: boolean
  autoUpdateEnabled: boolean
  updateFeedUrl: string
}

export interface JiraIssue {
  key: string
  summary: string
  description: string
  status: string
  issueType: string
  priority: string
  assignee?: string
  labels: string[]
  url: string
  readinessScore?: number
  readinessLevel?: 'ready' | 'partial' | 'needs-info'
  readinessHints?: string[]
  previouslyRun?: boolean
}

export interface CreateTicketInput {
  summary: string
  description: string
  issueType?: string
  priority?: string
  labels?: string[]
}

export interface ReviewFinding {
  severity: 'critical' | 'warning' | 'info'
  file?: string
  message: string
}

export interface ReviewResult {
  approved: boolean
  summary: string
  findings: ReviewFinding[]
  rawOutput: string
}

export interface PipelineRunResult {
  id?: string
  issueKey: string
  branchName: string
  commitHash?: string
  pullRequestUrl?: string
  review: ReviewResult
  stages: PipelineStageLog[]
  success: boolean
  error?: string
  dryRun?: boolean
  durationMs?: number
  diffPreview?: string
}

export interface PipelineHistoryEntry extends PipelineRunResult {
  id: string
  startedAt: string
  finishedAt: string
}

export interface PipelineStageLog {
  stage: PipelineStage
  message: string
  timestamp: string
  success: boolean
}

export interface GitStatus {
  branch: string
  isClean: boolean
  ahead: number
  behind: number
  remotes: string[]
  provider: GitProvider
  remoteUrl?: string
  owner?: string
  repo?: string
}

export interface GitRemoteInfo {
  provider: Exclude<GitProvider, 'auto'>
  owner: string
  repo: string
  remoteUrl: string
  host: string
}

export interface CICDWorkflowInfo {
  path: string
  exists: boolean
  content?: string
  provider: GitProvider
  scriptPath?: string
}

export interface SecretWireResult {
  provider: Exclude<GitProvider, 'auto'>
  secretName: string
  success: boolean
  message: string
}

export interface CICDDeployResult extends CICDWorkflowInfo {
  secretWired?: SecretWireResult
  pushed: boolean
  commitHash?: string
}

export interface AgentRunResult {
  status: 'finished' | 'error' | 'cancelled'
  result?: string
  runId?: string
  agentId?: string
}

export interface TrayStatus {
  polling: boolean
  pipelineRunning: boolean
  lastPollAt?: string
  pendingTickets: number
  queueLength: number
}

export interface PipelineAnalytics {
  totalRuns: number
  successRate: number
  avgDurationMs: number
  runsToday: number
  failedToday: number
  lastRunAt?: string
}

export interface ApprovalRequest {
  issueKey: string
  summary: string
  branchName: string
  diffPreview: string
  reviewSummary: string
}

export interface WebhookStatus {
  enabled: boolean
  running: boolean
  port: number
  url: string
  receivedCount: number
}

export interface QueueStatus {
  length: number
  processing: boolean
  items: Array<{ issueKey: string; summary: string; enqueuedAt: string }>
}

export interface SchedulerStatus {
  enabled: boolean
  expression: string
  nextRunAt?: string
  lastRunAt?: string
}

export interface UpdateStatus {
  checking: boolean
  available: boolean
  downloaded: boolean
  currentVersion: string
  updateVersion?: string
  error?: string
  message?: string
}

export interface BackendJob {
  id: string
  tenantId?: string
  issueKey: string
  summary: string
  description: string
  status: string
  source: string
  createdAt: string
  preferredWorkerId?: string
  affinityTags?: string[]
  progress?: Array<{ stage: string; message: string; timestamp: string; success: boolean }>
  result?: { success: boolean; branchName?: string; error?: string }
}

export interface BackendStats {
  jobsTotal: number
  jobsPending: number
  jobsRunning: number
  jobsCompleted: number
  jobsFailed: number
  jobsCancelled?: number
  workersOnline: number
  stuckJobsReleased?: number
  uptimeSeconds?: number
}

export interface BackendConnectionStatus {
  connected: boolean
  url: string
  workerRegistered: boolean
  stats?: BackendStats
  tenantId?: string
  error?: string
}

export interface BackendAuditEntry {
  id: string
  tenantId?: string
  type: string
  action: string
  detail?: string
  issueKey?: string
  jobId?: string
  timestamp: string
}

export interface BackendServerEvent {
  type: string
  tenantId?: string
  job?: BackendJob
  message?: string
  timestamp: string
}

export interface HealthStatus {
  ok: boolean
  message: string
  detail?: string
  checkedAt: string
}

export interface HealthReport {
  ready: boolean
  score: number
  checks: {
    config: HealthStatus
    jira: HealthStatus
    git: HealthStatus
    cursor: HealthStatus
    provider: HealthStatus
    backend?: HealthStatus
  }
}

export interface PipelineProgress {
  stage: PipelineStage
  percent: number
  label: string
}

export const PIPELINE_STAGE_WEIGHTS: Record<PipelineStage, number> = {
  idle: 0,
  preflight: 5,
  detecting: 10,
  generating: 35,
  reviewing: 55,
  'awaiting-approval': 65,
  committing: 75,
  pushing: 85,
  'creating-pr': 92,
  'updating-jira': 97,
  completed: 100,
  failed: 100
}

export const DEFAULT_JQL =
  'project = {projectKey} AND status = "To Do" AND labels = devflow-agent ORDER BY priority DESC, created ASC'

export const DEFAULT_BRANCH_TEMPLATE = 'feature/{key}-{slug}'

export const PRIORITY_ORDER = ['Highest', 'High', 'Medium', 'Low', 'Lowest']

export const DEFAULT_CONFIG: AppConfig = {
  cursorApiKey: '',
  jiraBaseUrl: '',
  jiraEmail: '',
  jiraApiToken: '',
  jiraProjectKey: 'PROJ',
  repoPath: '',
  gitRemote: 'origin',
  gitDefaultBranch: 'main',
  gitProvider: 'auto',
  githubToken: '',
  gitlabToken: '',
  gitlabBaseUrl: 'https://gitlab.com',
  bitbucketUsername: '',
  bitbucketAppPassword: '',
  autoRunPipeline: false,
  pollIntervalMinutes: 5,
  jiraJql: DEFAULT_JQL,
  minimizeToTray: true,
  startMinimized: false,
  trayNotifications: true,
  wireCiSecrets: true,
  agentModel: 'composer-2.5',
  maxReviewRetries: 2,
  customCodegenPrompt: '',
  customReviewPrompt: '',
  dryRunMode: false,
  requireApprovalBeforePush: false,
  autoCreatePullRequest: false,
  branchNameTemplate: DEFAULT_BRANCH_TEMPLATE,
  excludeIssueTypes: '',
  minPriority: '',
  batchQueueEnabled: true,
  maxQueueSize: 10,
  webhookEnabled: false,
  webhookPort: 3847,
  webhookSecret: '',
  cronEnabled: false,
  cronExpression: '0 9,17 * * 1-5',
  slackWebhookUrl: '',
  discordWebhookUrl: '',
  notifyOnSuccess: true,
  notifyOnFailure: true,
  preflightChecksEnabled: true,
  rollbackOnFailure: true,
  enrichFromJiraComments: true,
  smartTicketSort: true,
  apiRetryAttempts: 3,
  setupComplete: false,
  backendEnabled: false,
  backendUrl: 'http://localhost:8787',
  backendApiKey: '',
  backendWorkerEnabled: false,
  backendWorkerPollSeconds: 15,
  backendMachineId: '',
  backendTenantId: 'default',
  backendUseJwt: false,
  approvalHeadlessTimeoutMinutes: 30,
  backendWorkerTags: '',
  backendPreferLocalJobs: true,
  autoUpdateEnabled: true,
  updateFeedUrl: ''
}

export function issuePassesFilters(issue: JiraIssue, config: AppConfig): boolean {
  if (config.excludeIssueTypes.trim()) {
    const excluded = config.excludeIssueTypes.split(',').map((s) => s.trim().toLowerCase())
    if (excluded.includes(issue.issueType.toLowerCase())) return false
  }
  if (config.minPriority.trim()) {
    const minIdx = PRIORITY_ORDER.findIndex((p) => p.toLowerCase() === config.minPriority.toLowerCase())
    const issueIdx = PRIORITY_ORDER.findIndex((p) => p.toLowerCase() === issue.priority.toLowerCase())
    if (minIdx >= 0 && issueIdx >= 0 && issueIdx > minIdx) return false
  }
  return true
}

export function formatBranchName(template: string, issueKey: string, summary: string): string {
  const slug = summary
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
  return template
    .replace(/\{key\}/gi, issueKey.toLowerCase())
    .replace(/\{KEY\}/g, issueKey.toUpperCase())
    .replace(/\{slug\}/gi, slug)
    .replace(/\{summary\}/gi, slug)
}
