import { randomUUID } from 'crypto'
import { config } from '../../config.js'
import { getPool } from '../../db/pool.js'
import {
  CreateJobInput,
  Job,
  JobProgressEntry,
  JobResult,
  JobStatus
} from '../../types.js'
import { audit } from '../audit.store.js'
import { emitEvent } from '../../services/event-bus.js'
import { pickClaimableJob, WorkerAffinityMeta } from '../../services/affinity.service.js'

function rowToJob(row: Record<string, unknown>): Job {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    issueKey: String(row.issue_key),
    summary: String(row.summary),
    description: String(row.description),
    status: row.status as JobStatus,
    source: row.source as Job['source'],
    priority: row.priority as Job['priority'],
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    createdAt: new Date(row.created_at as string).toISOString(),
    claimedAt: row.claimed_at ? new Date(row.claimed_at as string).toISOString() : undefined,
    leaseExpiresAt: row.lease_expires_at
      ? new Date(row.lease_expires_at as string).toISOString()
      : undefined,
    completedAt: row.completed_at ? new Date(row.completed_at as string).toISOString() : undefined,
    workerId: row.worker_id ? String(row.worker_id) : undefined,
    preferredWorkerId: row.preferred_worker_id ? String(row.preferred_worker_id) : undefined,
    affinityTags: (row.affinity_tags as string[]) ?? [],
    progress: (row.progress as JobProgressEntry[]) ?? [],
    result: row.result as JobResult | undefined,
    webhookEventId: row.webhook_event_id ? String(row.webhook_event_id) : undefined
  }
}

export async function pgCreateJob(input: CreateJobInput, tenantId: string): Promise<Job> {
  const pool = getPool()
  const issueKey = input.issueKey.toUpperCase()
  const existing = await pool.query(
    `SELECT * FROM jobs WHERE tenant_id = $1 AND issue_key = $2
     AND status IN ('pending','claimed','running') LIMIT 1`,
    [tenantId, issueKey]
  )
  if (existing.rows[0]) return rowToJob(existing.rows[0])

  const id = randomUUID()
  const job: Job = {
    id,
    tenantId,
    issueKey,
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
  await pool.query(
    `INSERT INTO jobs (id, tenant_id, issue_key, summary, description, status, source, priority,
      attempts, max_attempts, webhook_event_id, preferred_worker_id, affinity_tags)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,$9,$10,$11,$12)`,
    [
      id,
      tenantId,
      issueKey,
      job.summary,
      job.description,
      job.status,
      job.source,
      job.priority,
      job.maxAttempts,
      input.webhookEventId ?? null,
      input.preferredWorkerId ?? null,
      JSON.stringify(input.affinityTags ?? [])
    ]
  )
  void audit('job', 'created', { jobId: id, issueKey, detail: job.source })
  emitEvent({ type: 'job_created', tenantId, job, timestamp: new Date().toISOString() })
  return job
}

export async function pgListJobs(tenantId: string, limit = 50, status?: JobStatus): Promise<Job[]> {
  const pool = getPool()
  const q = status
    ? `SELECT * FROM jobs WHERE tenant_id = $1 AND status = $2 ORDER BY created_at DESC LIMIT $3`
    : `SELECT * FROM jobs WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2`
  const params = status ? [tenantId, status, limit] : [tenantId, limit]
  const res = await pool.query(q, params)
  return res.rows.map(rowToJob)
}

export async function pgGetJob(id: string, tenantId?: string): Promise<Job | undefined> {
  const pool = getPool()
  const res = tenantId
    ? await pool.query(`SELECT * FROM jobs WHERE id = $1 AND tenant_id = $2`, [id, tenantId])
    : await pool.query(`SELECT * FROM jobs WHERE id = $1`, [id])
  return res.rows[0] ? rowToJob(res.rows[0]) : undefined
}

export async function pgClaimNextJob(
  workerId: string,
  tenantId: string,
  meta: WorkerAffinityMeta
): Promise<Job | null> {
  const pool = getPool()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const pending = await client.query(
      `SELECT * FROM jobs WHERE tenant_id = $1 AND status = 'pending'
       ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, created_at ASC
       FOR UPDATE SKIP LOCKED`,
      [tenantId]
    )
    const pick = pickClaimableJob(pending.rows.map(rowToJob), meta)
    if (!pick) {
      await client.query('ROLLBACK')
      return null
    }
    const lease = new Date(Date.now() + config.jobLeaseMinutes * 60_000).toISOString()
    await client.query(
      `UPDATE jobs SET status = 'claimed', worker_id = $1, attempts = attempts + 1,
       claimed_at = NOW(), lease_expires_at = $2 WHERE id = $3`,
      [workerId, lease, pick.id]
    )
    await client.query('COMMIT')
    const job = { ...pick, status: 'claimed' as JobStatus, workerId, attempts: pick.attempts + 1, claimedAt: new Date().toISOString(), leaseExpiresAt: lease }
    void audit('worker', 'claimed', { jobId: job.id, issueKey: job.issueKey, detail: workerId })
    emitEvent({ type: 'job_updated', tenantId, job, timestamp: new Date().toISOString() })
    return job
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

export async function pgMarkRunning(id: string, tenantId: string): Promise<Job | undefined> {
  const pool = getPool()
  const lease = new Date(Date.now() + config.jobLeaseMinutes * 60_000).toISOString()
  const res = await pool.query(
    `UPDATE jobs SET status = 'running', lease_expires_at = $1
     WHERE id = $2 AND tenant_id = $3 RETURNING *`,
    [lease, id, tenantId]
  )
  return res.rows[0] ? rowToJob(res.rows[0]) : undefined
}

export async function pgAppendProgress(
  id: string,
  tenantId: string,
  entry: JobProgressEntry
): Promise<Job | undefined> {
  const pool = getPool()
  const lease = new Date(Date.now() + config.jobLeaseMinutes * 60_000).toISOString()
  const res = await pool.query(
    `UPDATE jobs SET progress = progress || $1::jsonb,
     status = CASE WHEN status = 'claimed' THEN 'running' ELSE status END,
     lease_expires_at = $2
     WHERE id = $3 AND tenant_id = $4 RETURNING *`,
    [JSON.stringify([entry]), lease, id, tenantId]
  )
  const job = res.rows[0] ? rowToJob(res.rows[0]) : undefined
  if (job) emitEvent({ type: 'job_updated', tenantId, job, timestamp: new Date().toISOString() })
  return job
}

export async function pgCompleteJob(
  id: string,
  tenantId: string,
  result: JobResult
): Promise<Job | undefined> {
  const pool = getPool()
  const existing = await pgGetJob(id, tenantId)
  if (!existing) return undefined

  if (!result.success && existing.attempts < existing.maxAttempts) {
    await pool.query(
      `UPDATE jobs SET status = 'pending', worker_id = NULL, claimed_at = NULL,
       lease_expires_at = NULL, source = 'retry', priority = 'high' WHERE id = $1`,
      [id]
    )
    const job = (await pgGetJob(id, tenantId))!
    void audit('job', 'requeued', { jobId: id, issueKey: job.issueKey, detail: `attempt ${job.attempts}/${job.maxAttempts}` })
    emitEvent({ type: 'job_updated', tenantId, job, timestamp: new Date().toISOString() })
    return job
  }

  const status = result.success ? 'completed' : 'failed'
  const res = await pool.query(
    `UPDATE jobs SET status = $1, result = $2, completed_at = NOW(), lease_expires_at = NULL
     WHERE id = $3 AND tenant_id = $4 RETURNING *`,
    [status, JSON.stringify(result), id, tenantId]
  )
  const job = res.rows[0] ? rowToJob(res.rows[0]) : undefined
  if (job) {
    void audit('job', result.success ? 'completed' : 'failed', { jobId: id, issueKey: job.issueKey, detail: result.error })
    emitEvent({ type: 'job_completed', tenantId, job, timestamp: new Date().toISOString() })
  }
  return job
}

export async function pgCancelJob(id: string, tenantId: string): Promise<Job | undefined> {
  const pool = getPool()
  const res = await pool.query(
    `UPDATE jobs SET status = 'cancelled', completed_at = NOW()
     WHERE id = $1 AND tenant_id = $2 AND status NOT IN ('completed','cancelled') RETURNING *`,
    [id, tenantId]
  )
  const job = res.rows[0] ? rowToJob(res.rows[0]) : undefined
  if (job) void audit('job', 'cancelled', { jobId: id, issueKey: job.issueKey })
  return job
}

export async function pgRetryJob(id: string, tenantId: string): Promise<Job | undefined> {
  const pool = getPool()
  const res = await pool.query(
    `UPDATE jobs SET status = 'pending', worker_id = NULL, claimed_at = NULL,
     completed_at = NULL, lease_expires_at = NULL, result = NULL, progress = '[]'::jsonb,
     source = 'retry', priority = 'high'
     WHERE id = $1 AND tenant_id = $2 AND status NOT IN ('pending','claimed','running') RETURNING *`,
    [id, tenantId]
  )
  const job = res.rows[0] ? rowToJob(res.rows[0]) : undefined
  if (job) {
    void audit('admin', 'retry', { jobId: id, issueKey: job.issueKey })
    emitEvent({ type: 'job_updated', tenantId, job, timestamp: new Date().toISOString() })
  }
  return job
}

export async function pgReleaseStuckJobs(tenantId?: string): Promise<number> {
  const pool = getPool()
  const leaseCutoff = new Date(Date.now()).toISOString()
  const q = tenantId
    ? `UPDATE jobs SET status = 'pending', worker_id = NULL, claimed_at = NULL,
       lease_expires_at = NULL, priority = 'high'
       WHERE tenant_id = $1 AND status IN ('claimed','running')
       AND lease_expires_at IS NOT NULL AND lease_expires_at < $2`
    : `UPDATE jobs SET status = 'pending', worker_id = NULL, claimed_at = NULL,
       lease_expires_at = NULL, priority = 'high'
       WHERE status IN ('claimed','running')
       AND lease_expires_at IS NOT NULL AND lease_expires_at < $1`
  const res = await pool.query(q, tenantId ? [tenantId, leaseCutoff] : [leaseCutoff])
  return res.rowCount ?? 0
}

export async function pgCleanupOldJobs(tenantId?: string): Promise<number> {
  const pool = getPool()
  const cutoff = new Date(Date.now() - config.jobRetentionDays * 86400_000).toISOString()
  const q = tenantId
    ? `DELETE FROM jobs WHERE tenant_id = $1 AND status NOT IN ('pending','claimed','running')
       AND COALESCE(completed_at, created_at) < $2`
    : `DELETE FROM jobs WHERE status NOT IN ('pending','claimed','running')
       AND COALESCE(completed_at, created_at) < $1`
  const res = await pool.query(q, tenantId ? [tenantId, cutoff] : [cutoff])
  return res.rowCount ?? 0
}

export async function pgCountByStatus(tenantId: string): Promise<Record<JobStatus, number>> {
  const pool = getPool()
  const counts: Record<JobStatus, number> = {
    pending: 0,
    claimed: 0,
    running: 0,
    completed: 0,
    failed: 0,
    cancelled: 0
  }
  const res = await pool.query(
    `SELECT status, COUNT(*)::int AS c FROM jobs WHERE tenant_id = $1 GROUP BY status`,
    [tenantId]
  )
  for (const row of res.rows) counts[row.status as JobStatus] = row.c
  return counts
}

export async function pgCountAllTenants(): Promise<Record<JobStatus, number>> {
  const pool = getPool()
  const counts: Record<JobStatus, number> = {
    pending: 0,
    claimed: 0,
    running: 0,
    completed: 0,
    failed: 0,
    cancelled: 0
  }
  const res = await pool.query(`SELECT status, COUNT(*)::int AS c FROM jobs GROUP BY status`)
  for (const row of res.rows) counts[row.status as JobStatus] = row.c
  return counts
}
