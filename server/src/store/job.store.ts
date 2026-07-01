import { randomUUID } from 'crypto'
import { config } from '../config.js'
import { getTenantId } from '../context.js'
import { usePostgres } from '../db/pool.js'
import { CreateJobInput, Job, JobProgressEntry, JobResult, JobStatus } from '../types.js'
import { dataPath, readJsonFile, writeJsonFile } from './persistence.js'
import { withStoreLock } from './lock.js'
import { audit } from './audit.store.js'
import { emitEvent } from '../services/event-bus.js'
import { pickClaimableJob } from '../services/affinity.service.js'
import { getWorker } from './worker.store.js'
import * as pg from './postgres/job.store.js'

const FILE = () => dataPath(config.dataDir, 'jobs.json')
const MAX_JOBS = 1000

interface JobDb {
  jobs: Job[]
}

function load(): JobDb {
  const db = readJsonFile<JobDb>(FILE(), { jobs: [] })
  for (const j of db.jobs) {
    if (!j.tenantId) j.tenantId = config.defaultTenantId
    if (!j.affinityTags) j.affinityTags = []
  }
  return db
}

function save(db: JobDb): void {
  db.jobs = db.jobs.slice(0, MAX_JOBS)
  writeJsonFile(FILE(), db)
}

export async function createJob(input: CreateJobInput): Promise<Job> {
  const tenantId = getTenantId()
  if (usePostgres()) return pg.pgCreateJob(input, tenantId)

  return withStoreLock(async () => {
    const db = load()
    const existing = db.jobs.find(
      (j) =>
        j.tenantId === tenantId &&
        j.issueKey === input.issueKey.toUpperCase() &&
        (j.status === 'pending' || j.status === 'claimed' || j.status === 'running')
    )
    if (existing) return existing

    const job: Job = {
      id: randomUUID(),
      tenantId,
      issueKey: input.issueKey.toUpperCase(),
      summary: input.summary ?? input.issueKey,
      description: input.description ?? '',
      status: 'pending',
      source: input.source ?? 'api',
      priority: input.priority ?? 'normal',
      attempts: 0,
      maxAttempts: config.maxJobRetries + 1,
      createdAt: new Date().toISOString(),
      progress: [],
      webhookEventId: input.webhookEventId,
      preferredWorkerId: input.preferredWorkerId,
      affinityTags: input.affinityTags ?? []
    }
    db.jobs.unshift(job)
    save(db)
    void audit('job', 'created', { jobId: job.id, issueKey: job.issueKey, detail: job.source })
    emitEvent({ type: 'job_created', tenantId, job, timestamp: new Date().toISOString() })
    return job
  })
}

export async function listJobs(limit = 50, status?: JobStatus): Promise<Job[]> {
  const tenantId = getTenantId()
  if (usePostgres()) return pg.pgListJobs(tenantId, limit, status)
  const jobs = load().jobs.filter((j) => j.tenantId === tenantId)
  if (status) return jobs.filter((j) => j.status === status).slice(0, limit)
  return jobs.slice(0, limit)
}

export function getJob(id: string): Job | undefined {
  const tenantId = getTenantId()
  if (usePostgres()) {
    return undefined // sync get not supported for postgres — use getJobAsync
  }
  return load().jobs.find((j) => j.id === id && j.tenantId === tenantId)
}

export async function getJobAsync(id: string): Promise<Job | undefined> {
  const tenantId = getTenantId()
  if (usePostgres()) return pg.pgGetJob(id, tenantId)
  return getJob(id)
}

export async function claimNextJob(workerId: string): Promise<Job | null> {
  const tenantId = getTenantId()
  const worker = await getWorker(workerId)
  const meta = { machineId: workerId, tags: worker?.tags, repoPath: worker?.repoPath }
  if (usePostgres()) return pg.pgClaimNextJob(workerId, tenantId, meta)

  return withStoreLock(async () => {
    const db = load()
    const job = pickClaimableJob(
      db.jobs.filter((j) => j.tenantId === tenantId),
      meta
    )
    if (!job) return null
    job.status = 'claimed'
    job.workerId = workerId
    job.attempts += 1
    job.claimedAt = new Date().toISOString()
    job.leaseExpiresAt = new Date(Date.now() + config.jobLeaseMinutes * 60_000).toISOString()
    save(db)
    void audit('worker', 'claimed', { jobId: job.id, issueKey: job.issueKey, detail: workerId })
    emitEvent({ type: 'job_updated', tenantId, job, timestamp: new Date().toISOString() })
    return job
  })
}

export async function markRunning(id: string): Promise<Job | undefined> {
  const tenantId = getTenantId()
  if (usePostgres()) return pg.pgMarkRunning(id, tenantId)

  return withStoreLock(async () => {
    const db = load()
    const job = db.jobs.find((j) => j.id === id && j.tenantId === tenantId)
    if (!job) return undefined
    job.status = 'running'
    job.leaseExpiresAt = new Date(Date.now() + config.jobLeaseMinutes * 60_000).toISOString()
    save(db)
    return job
  })
}

export async function appendProgress(id: string, entry: JobProgressEntry): Promise<Job | undefined> {
  const tenantId = getTenantId()
  if (usePostgres()) return pg.pgAppendProgress(id, tenantId, entry)

  return withStoreLock(async () => {
    const db = load()
    const job = db.jobs.find((j) => j.id === id && j.tenantId === tenantId)
    if (!job) return undefined
    job.progress.push(entry)
    if (job.status === 'claimed') job.status = 'running'
    job.leaseExpiresAt = new Date(Date.now() + config.jobLeaseMinutes * 60_000).toISOString()
    save(db)
    emitEvent({ type: 'job_updated', tenantId, job, timestamp: new Date().toISOString() })
    return job
  })
}

export async function completeJob(id: string, result: JobResult): Promise<Job | undefined> {
  const tenantId = getTenantId()
  if (usePostgres()) return pg.pgCompleteJob(id, tenantId, result)

  return withStoreLock(async () => {
    const db = load()
    const job = db.jobs.find((j) => j.id === id && j.tenantId === tenantId)
    if (!job) return undefined

    if (!result.success && job.attempts < job.maxAttempts) {
      job.status = 'pending'
      job.workerId = undefined
      job.claimedAt = undefined
      job.leaseExpiresAt = undefined
      job.source = 'retry'
      job.priority = 'high'
      save(db)
      void audit('job', 'requeued', {
        jobId: job.id,
        issueKey: job.issueKey,
        detail: `attempt ${job.attempts}/${job.maxAttempts}`
      })
      emitEvent({ type: 'job_updated', tenantId, job, timestamp: new Date().toISOString() })
      return job
    }

    job.status = result.success ? 'completed' : 'failed'
    job.result = result
    job.completedAt = new Date().toISOString()
    job.leaseExpiresAt = undefined
    save(db)
    void audit('job', result.success ? 'completed' : 'failed', {
      jobId: job.id,
      issueKey: job.issueKey,
      detail: result.error
    })
    emitEvent({ type: 'job_completed', tenantId, job, timestamp: new Date().toISOString() })
    return job
  })
}

export async function cancelJob(id: string): Promise<Job | undefined> {
  const tenantId = getTenantId()
  if (usePostgres()) return pg.pgCancelJob(id, tenantId)

  return withStoreLock(async () => {
    const db = load()
    const job = db.jobs.find((j) => j.id === id && j.tenantId === tenantId)
    if (!job || job.status === 'completed') return undefined
    job.status = 'cancelled'
    job.completedAt = new Date().toISOString()
    save(db)
    void audit('job', 'cancelled', { jobId: id, issueKey: job.issueKey })
    return job
  })
}

export async function retryJob(id: string): Promise<Job | undefined> {
  const tenantId = getTenantId()
  if (usePostgres()) return pg.pgRetryJob(id, tenantId)

  return withStoreLock(async () => {
    const db = load()
    const job = db.jobs.find((j) => j.id === id && j.tenantId === tenantId)
    if (!job || job.status === 'pending' || job.status === 'running') return undefined
    job.status = 'pending'
    job.workerId = undefined
    job.claimedAt = undefined
    job.completedAt = undefined
    job.leaseExpiresAt = undefined
    job.result = undefined
    job.progress = []
    job.source = 'retry'
    job.priority = 'high'
    save(db)
    void audit('admin', 'retry', { jobId: id, issueKey: job.issueKey })
    emitEvent({ type: 'job_updated', tenantId, job, timestamp: new Date().toISOString() })
    return job
  })
}

export async function releaseStuckJobs(): Promise<number> {
  const tenantId = getTenantId()
  if (usePostgres()) return pg.pgReleaseStuckJobs(tenantId)

  return withStoreLock(async () => {
    const db = load()
    const now = Date.now()
    let count = 0
    for (const job of db.jobs) {
      if (job.tenantId !== tenantId) continue
      if (job.status !== 'claimed' && job.status !== 'running') continue
      const lease = job.leaseExpiresAt ? new Date(job.leaseExpiresAt).getTime() : 0
      const claimed = job.claimedAt ? new Date(job.claimedAt).getTime() : 0
      const expired =
        (lease > 0 && lease < now) ||
        (claimed > 0 && claimed + config.jobLeaseMinutes * 60_000 < now)
      if (!expired) continue
      job.status = 'pending'
      job.workerId = undefined
      job.claimedAt = undefined
      job.leaseExpiresAt = undefined
      job.priority = 'high'
      count++
      void audit('system', 'stuck_released', { jobId: job.id, issueKey: job.issueKey })
    }
    if (count > 0) save(db)
    return count
  })
}

export async function cleanupOldJobs(): Promise<number> {
  const tenantId = getTenantId()
  if (usePostgres()) return pg.pgCleanupOldJobs(tenantId)

  return withStoreLock(async () => {
    const db = load()
    const cutoff = Date.now() - config.jobRetentionDays * 24 * 60 * 60_000
    const before = db.jobs.length
    db.jobs = db.jobs.filter((j) => {
      if (j.tenantId !== tenantId) return true
      if (j.status === 'pending' || j.status === 'claimed' || j.status === 'running') return true
      const done = j.completedAt ?? j.createdAt
      return new Date(done).getTime() >= cutoff
    })
    save(db)
    return before - db.jobs.length
  })
}

export function countByStatus(): Record<JobStatus, number> {
  const tenantId = getTenantId()
  const counts: Record<JobStatus, number> = {
    pending: 0,
    claimed: 0,
    running: 0,
    completed: 0,
    failed: 0,
    cancelled: 0
  }
  for (const job of load().jobs) {
    if (job.tenantId !== tenantId) continue
    counts[job.status]++
  }
  return counts
}

export async function countByStatusAsync(): Promise<Record<JobStatus, number>> {
  const tenantId = getTenantId()
  if (usePostgres()) return pg.pgCountByStatus(tenantId)
  return countByStatus()
}

export function countAllByStatus(): Record<JobStatus, number> {
  const counts: Record<JobStatus, number> = {
    pending: 0,
    claimed: 0,
    running: 0,
    completed: 0,
    failed: 0,
    cancelled: 0
  }
  for (const job of load().jobs) counts[job.status]++
  return counts
}

export async function countAllByStatusAsync(): Promise<Record<JobStatus, number>> {
  if (usePostgres()) return pg.pgCountAllTenants()
  return countAllByStatus()
}
