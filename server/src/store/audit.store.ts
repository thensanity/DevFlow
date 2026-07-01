import { config } from '../config.js'
import { getTenantId } from '../context.js'
import { getPool, usePostgres } from '../db/pool.js'
import { getRedis } from '../db/redis.js'
import { AuditEntry } from '../types.js'
import { dataPath, newId } from './persistence.js'
import { withStoreLock } from './lock.js'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname } from 'path'

const FILE = () => dataPath(config.dataDir, 'audit.log')
const DEDUP_FILE = () => dataPath(config.dataDir, 'webhook-dedup.json')

interface DedupEntry {
  key: string
  at: string
}

export async function audit(
  type: AuditEntry['type'],
  action: string,
  detail?: { detail?: string; issueKey?: string; jobId?: string }
): Promise<void> {
  const tenantId = getTenantId()
  const entry: AuditEntry = {
    id: newId(),
    tenantId,
    type,
    action,
    detail: detail?.detail,
    issueKey: detail?.issueKey,
    jobId: detail?.jobId,
    timestamp: new Date().toISOString()
  }

  if (usePostgres()) {
    const pool = getPool()
    await pool.query(
      `INSERT INTO audit_log (id, tenant_id, type, action, detail, issue_key, job_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [entry.id, tenantId, type, action, detail?.detail ?? null, detail?.issueKey ?? null, detail?.jobId ?? null]
    )
    return
  }

  await withStoreLock(async () => {
    const path = FILE()
    if (!existsSync(dirname(path))) mkdirSync(dirname(path), { recursive: true })
    appendFileSync(path, JSON.stringify(entry) + '\n', 'utf-8')
  })
}

export async function readAuditLog(limit = 100): Promise<AuditEntry[]> {
  const tenantId = getTenantId()
  if (usePostgres()) {
    const pool = getPool()
    const res = await pool.query(
      `SELECT id, tenant_id, type, action, detail, issue_key, job_id, created_at
       FROM audit_log WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [tenantId, limit]
    )
    return res.rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      type: r.type,
      action: r.action,
      detail: r.detail,
      issueKey: r.issue_key,
      jobId: r.job_id,
      timestamp: new Date(r.created_at).toISOString()
    }))
  }

  const path = FILE()
  if (!existsSync(path)) return []
  try {
    return readFileSync(path, 'utf-8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as AuditEntry)
      .filter((e) => (e.tenantId ?? config.defaultTenantId) === tenantId)
      .slice(-limit)
      .reverse()
  } catch {
    return []
  }
}

export async function isDuplicateWebhook(issueKey: string, eventId?: string): Promise<boolean> {
  const tenantId = getTenantId()
  const dedupKey = `${tenantId}:${eventId ?? issueKey}:${Math.floor(Date.now() / (config.webhookDedupMinutes * 60_000))}`
  const ttlSec = config.webhookDedupMinutes * 60

  const redis = getRedis()
  if (redis) {
    const ok = await redis.set(`devflow:dedup:${dedupKey}`, '1', 'EX', ttlSec, 'NX')
    return ok !== 'OK'
  }

  return withStoreLock(async () => {
    let db: DedupEntry[] = []
    try {
      if (existsSync(DEDUP_FILE())) {
        db = JSON.parse(readFileSync(DEDUP_FILE(), 'utf-8')) as DedupEntry[]
      }
    } catch {
      db = []
    }
    const cutoff = Date.now() - config.webhookDedupMinutes * 60_000
    const fresh = db.filter((e) => new Date(e.at).getTime() >= cutoff)
    if (fresh.some((e) => e.key === dedupKey)) return true
    fresh.push({ key: dedupKey, at: new Date().toISOString() })
    if (!existsSync(dirname(DEDUP_FILE()))) mkdirSync(dirname(DEDUP_FILE()), { recursive: true })
    writeFileSync(DEDUP_FILE(), JSON.stringify(fresh.slice(-500), null, 2), 'utf-8')
    return false
  })
}
