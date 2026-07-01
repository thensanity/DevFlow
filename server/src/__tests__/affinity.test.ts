import { describe, expect, it } from 'vitest'
import { jobMatchesWorker, parseTags, pickClaimableJob } from '../services/affinity.service.js'
import { Job } from '../types.js'

const baseJob = (over: Partial<Job>): Job => ({
  id: '1',
  tenantId: 'default',
  issueKey: 'PROJ-1',
  summary: 'Test',
  description: '',
  status: 'pending',
  source: 'api',
  priority: 'normal',
  attempts: 0,
  maxAttempts: 3,
  createdAt: new Date().toISOString(),
  progress: [],
  ...over
})

describe('affinity.service', () => {
  it('parseTags splits comma-separated string', () => {
    expect(parseTags('frontend, team-a')).toEqual(['frontend', 'team-a'])
  })

  it('rejects worker when preferredWorkerId mismatches', () => {
    const job = baseJob({ preferredWorkerId: 'worker-a' })
    expect(jobMatchesWorker(job, { machineId: 'worker-b' })).toBe(false)
    expect(jobMatchesWorker(job, { machineId: 'worker-a' })).toBe(true)
  })

  it('requires all affinity tags on worker', () => {
    const job = baseJob({ affinityTags: ['frontend', 'team-a'] })
    expect(jobMatchesWorker(job, { machineId: 'w1', tags: ['frontend'] })).toBe(false)
    expect(jobMatchesWorker(job, { machineId: 'w1', tags: ['frontend', 'team-a'] })).toBe(true)
  })

  it('pickClaimableJob respects priority and affinity', () => {
    const jobs = [
      baseJob({ id: 'a', issueKey: 'A', preferredWorkerId: 'other' }),
      baseJob({ id: 'b', issueKey: 'B', priority: 'high' }),
      baseJob({ id: 'c', issueKey: 'C', affinityTags: ['gpu'] })
    ]
    const picked = pickClaimableJob(jobs, { machineId: 'worker-1', tags: ['gpu'] })
    expect(picked?.id).toBe('b')
  })
})
