import { Job } from '../types.js'

export interface WorkerAffinityMeta {
  machineId: string
  tags?: string[]
  repoPath?: string
}

/** Returns true if this worker is allowed to claim the job. */
export function jobMatchesWorker(job: Job, worker: WorkerAffinityMeta): boolean {
  if (job.preferredWorkerId && job.preferredWorkerId !== worker.machineId) {
    return false
  }
  if (job.affinityTags?.length) {
    const workerTags = new Set((worker.tags ?? []).map((t) => t.toLowerCase()))
    const required = job.affinityTags.map((t) => t.toLowerCase())
    if (!required.every((t) => workerTags.has(t))) return false
  }
  return true
}

export function parseTags(raw?: string | string[]): string[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw.map((t) => t.trim()).filter(Boolean)
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
}

const PRIORITY_RANK = { high: 0, normal: 1, low: 2 }

export function sortPendingJobs(jobs: Job[]): Job[] {
  return [...jobs].sort((a, b) => {
    const pa = PRIORITY_RANK[a.priority] ?? 1
    const pb = PRIORITY_RANK[b.priority] ?? 1
    if (pa !== pb) return pa - pb
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  })
}

export function pickClaimableJob(jobs: Job[], worker: WorkerAffinityMeta): Job | undefined {
  const pending = jobs.filter((j) => j.status === 'pending' && jobMatchesWorker(j, worker))
  return sortPendingJobs(pending)[0]
}
