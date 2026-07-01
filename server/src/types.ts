export type JobStatus = 'pending' | 'claimed' | 'running' | 'completed' | 'failed' | 'cancelled'

export type JobSource = 'webhook' | 'manual' | 'api' | 'scheduler' | 'retry'

export type JobPriority = 'high' | 'normal' | 'low'

export interface JobProgressEntry {
  stage: string
  message: string
  timestamp: string
  success: boolean
}

export interface JobResult {
  success: boolean
  branchName?: string
  commitHash?: string
  pullRequestUrl?: string
  error?: string
  durationMs?: number
  dryRun?: boolean
}

export interface Job {
  id: string
  tenantId: string
  issueKey: string
  summary: string
  description: string
  status: JobStatus
  source: JobSource
  priority: JobPriority
  attempts: number
  maxAttempts: number
  createdAt: string
  claimedAt?: string
  leaseExpiresAt?: string
  completedAt?: string
  workerId?: string
  preferredWorkerId?: string
  affinityTags?: string[]
  progress: JobProgressEntry[]
  result?: JobResult
  webhookEventId?: string
}

export interface WorkerRegistration {
  machineId: string
  tenantId: string
  hostname: string
  version: string
  lastSeenAt: string
  busy: boolean
  tags?: string[]
  repoPath?: string
}

export interface BackendStats {
  jobsTotal: number
  jobsPending: number
  jobsRunning: number
  jobsCompleted: number
  jobsFailed: number
  jobsCancelled: number
  workersOnline: number
  stuckJobsReleased: number
  workers: WorkerRegistration[]
  uptimeSeconds: number
}

export interface CreateJobInput {
  issueKey: string
  summary?: string
  description?: string
  source?: JobSource
  priority?: JobPriority
  webhookEventId?: string
  preferredWorkerId?: string
  affinityTags?: string[]
}

export interface AuditEntry {
  id: string
  tenantId: string
  type: 'webhook' | 'job' | 'worker' | 'admin' | 'system' | 'auth'
  action: string
  detail?: string
  issueKey?: string
  jobId?: string
  timestamp: string
}

export interface HealthDetail {
  status: 'ok' | 'degraded'
  service: string
  version: string
  storageDriver: string
  redisEnabled: boolean
  multiTenant: boolean
  uptimeSeconds: number
  timestamp: string
  stats: Omit<BackendStats, 'workers' | 'uptimeSeconds'>
  warnings: string[]
}

export interface ServerEvent {
  type: 'job_created' | 'job_updated' | 'job_completed' | 'worker_online' | 'maintenance'
  tenantId?: string
  job?: Job
  message?: string
  timestamp: string
}

export interface TenantInfo {
  id: string
  slug: string
  name: string
}

export interface AuthTokenResponse {
  token: string
  expiresIn: string
  tenantId: string
  role: 'admin' | 'worker'
}
