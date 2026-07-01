import { FastifyInstance } from 'fastify'
import {
  appendProgress,
  claimNextJob,
  completeJob,
  getJobAsync,
  markRunning
} from '../store/job.store.js'
import { heartbeat, registerWorker } from '../store/worker.store.js'
import { notifyJobFinished } from '../services/notify.service.js'
import { JobProgressEntry, JobResult } from '../types.js'
import { jobsCompleted, jobsFailed } from './metrics.js'
import { getTenantId } from '../context.js'

export async function workerRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Body: { machineId: string; hostname: string; version: string; tags?: string[]; repoPath?: string } }>(
    '/api/worker/register',
    async (request, reply) => {
      const { machineId, hostname, version, tags, repoPath } = request.body ?? {}
      if (!machineId) return reply.code(400).send({ error: 'machineId required' })
      const worker = await registerWorker({
        machineId,
        hostname: hostname ?? 'unknown',
        version: version ?? '1.0.0',
        busy: false,
        tags: tags ?? [],
        repoPath
      })
      return worker
    }
  )

  app.post<{ Body: { machineId: string; busy: boolean } }>(
    '/api/worker/heartbeat',
    async (request, reply) => {
      const { machineId, busy } = request.body ?? {}
      if (!machineId) return reply.code(400).send({ error: 'machineId required' })
      const worker = await heartbeat(machineId, busy ?? false)
      if (!worker) return reply.code(404).send({ error: 'Worker not registered' })
      return worker
    }
  )

  app.get<{ Querystring: { machineId: string } }>(
    '/api/worker/jobs/next',
    async (request, reply) => {
      const machineId = request.query.machineId
      if (!machineId) return reply.code(400).send({ error: 'machineId query required' })

      await heartbeat(machineId, false)
      const job = await claimNextJob(machineId)
      if (!job) return reply.code(204).send()
      await markRunning(job.id)
      return job
    }
  )

  app.post<{ Params: { id: string }; Body: JobProgressEntry }>(
    '/api/worker/jobs/:id/progress',
    async (request, reply) => {
      const job = await appendProgress(request.params.id, {
        ...request.body,
        timestamp: request.body.timestamp ?? new Date().toISOString()
      })
      if (!job) return reply.code(404).send({ error: 'Job not found' })
      return { ok: true }
    }
  )

  app.post<{ Params: { id: string }; Body: JobResult }>(
    '/api/worker/jobs/:id/complete',
    async (request, reply) => {
      const tenantId = getTenantId()
      const job = await completeJob(request.params.id, request.body)
      if (!job) return reply.code(404).send({ error: 'Job not found' })
      if (job.workerId) await heartbeat(job.workerId, false)
      if (job.status === 'completed' || job.status === 'failed') {
        await notifyJobFinished(job)
        if (job.status === 'completed') jobsCompleted.inc({ tenant: tenantId })
        else jobsFailed.inc({ tenant: tenantId })
      }
      return job
    }
  )

  app.get<{ Params: { id: string } }>('/api/worker/jobs/:id', async (request, reply) => {
    const job = await getJobAsync(request.params.id)
    if (!job) return reply.code(404).send({ error: 'Job not found' })
    return job
  })
}
