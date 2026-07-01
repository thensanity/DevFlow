import { config } from '../config.js'
import { getTenantId } from '../context.js'
import { getPool, usePostgres } from '../db/pool.js'
import { WorkerRegistration } from '../types.js'
import { dataPath, readJsonFile, writeJsonFile } from './persistence.js'
import { withStoreLock } from './lock.js'

const FILE = () => dataPath(config.dataDir, 'workers.json')
const STALE_MS = 90_000

interface WorkerDb {
  workers: WorkerRegistration[]
}

function rowToWorker(row: Record<string, unknown>): WorkerRegistration {
  return {
    machineId: String(row.machine_id ?? row.machineId),
    tenantId: String(row.tenant_id ?? row.tenantId),
    hostname: String(row.hostname),
    version: String(row.version),
    lastSeenAt: new Date(row.last_seen_at as string).toISOString(),
    busy: Boolean(row.busy),
    tags: (row.tags as string[]) ?? [],
    repoPath: row.repo_path ? String(row.repo_path) : row.repoPath ? String(row.repoPath) : undefined
  }
}

export async function registerWorker(
  reg: Omit<WorkerRegistration, 'lastSeenAt' | 'tenantId'>
): Promise<WorkerRegistration> {
  const tenantId = getTenantId()
  if (usePostgres()) {
    const pool = getPool()
    const now = new Date().toISOString()
    await pool.query(
      `INSERT INTO workers (machine_id, tenant_id, hostname, version, last_seen_at, busy, tags, repo_path)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (tenant_id, machine_id) DO UPDATE SET
         hostname = EXCLUDED.hostname, version = EXCLUDED.version,
         last_seen_at = EXCLUDED.last_seen_at, busy = EXCLUDED.busy,
         tags = EXCLUDED.tags, repo_path = EXCLUDED.repo_path`,
      [
        reg.machineId,
        tenantId,
        reg.hostname,
        reg.version,
        now,
        reg.busy,
        JSON.stringify(reg.tags ?? []),
        reg.repoPath ?? null
      ]
    )
    return { ...reg, tenantId, lastSeenAt: now }
  }

  return withStoreLock(async () => {
    const db = readJsonFile<WorkerDb>(FILE(), { workers: [] })
    const now = new Date().toISOString()
    let existing = db.workers.find((w) => w.machineId === reg.machineId && w.tenantId === tenantId)
    if (existing) {
      Object.assign(existing, reg, { tenantId, lastSeenAt: now })
    } else {
      existing = { ...reg, tenantId, lastSeenAt: now }
      db.workers.push(existing)
    }
    writeJsonFile(FILE(), db)
    return existing
  })
}

export async function getWorker(machineId: string): Promise<WorkerRegistration | undefined> {
  const tenantId = getTenantId()
  if (usePostgres()) {
    const pool = getPool()
    const res = await pool.query(
      `SELECT * FROM workers WHERE machine_id = $1 AND tenant_id = $2`,
      [machineId, tenantId]
    )
    return res.rows[0] ? rowToWorker(res.rows[0]) : undefined
  }
  const db = readJsonFile<WorkerDb>(FILE(), { workers: [] })
  return db.workers.find((w) => w.machineId === machineId && w.tenantId === tenantId)
}

export async function heartbeat(
  machineId: string,
  busy: boolean
): Promise<WorkerRegistration | undefined> {
  const tenantId = getTenantId()
  if (usePostgres()) {
    const pool = getPool()
    const now = new Date().toISOString()
    const res = await pool.query(
      `UPDATE workers SET last_seen_at = $1, busy = $2
       WHERE machine_id = $3 AND tenant_id = $4 RETURNING *`,
      [now, busy, machineId, tenantId]
    )
    return res.rows[0] ? rowToWorker(res.rows[0]) : undefined
  }

  return withStoreLock(async () => {
    const db = readJsonFile<WorkerDb>(FILE(), { workers: [] })
    const worker = db.workers.find((w) => w.machineId === machineId && w.tenantId === tenantId)
    if (!worker) return undefined
    worker.lastSeenAt = new Date().toISOString()
    worker.busy = busy
    writeJsonFile(FILE(), db)
    return worker
  })
}

export function getOnlineWorkers(): WorkerRegistration[] {
  const tenantId = getTenantId()
  const cutoff = Date.now() - STALE_MS
  if (usePostgres()) {
    return []
  }
  const db = readJsonFile<WorkerDb>(FILE(), { workers: [] })
  return db.workers.filter(
    (w) => w.tenantId === tenantId && new Date(w.lastSeenAt).getTime() >= cutoff
  )
}

export async function getAllOnlineWorkersAsync(): Promise<WorkerRegistration[]> {
  const cutoff = Date.now() - STALE_MS
  if (usePostgres()) {
    const pool = getPool()
    const res = await pool.query(`SELECT * FROM workers WHERE last_seen_at >= $1`, [
      new Date(cutoff).toISOString()
    ])
    return res.rows.map(rowToWorker)
  }
  const db = readJsonFile<WorkerDb>(FILE(), { workers: [] })
  return db.workers.filter((w) => new Date(w.lastSeenAt).getTime() >= cutoff)
}

export async function getOnlineWorkersAsync(): Promise<WorkerRegistration[]> {
  const tenantId = getTenantId()
  const all = await getAllOnlineWorkersAsync()
  return all.filter((w) => w.tenantId === tenantId)
}
