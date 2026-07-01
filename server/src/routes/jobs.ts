import { FastifyInstance } from 'fastify'
import { cancelJob, createJob, getJobAsync, listJobs, retryJob } from '../store/job.store.js'
import { CreateJobInput, JobStatus } from '../types.js'
import { jobsCreated } from './metrics.js'
import { getTenantId } from '../context.js'

export async function jobRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/jobs', async (request) => {
    const query = request.query as { limit?: string; status?: JobStatus }
    const limit = Math.min(Number(query.limit ?? 50), 100)
    return { jobs: await listJobs(limit, query.status), tenantId: getTenantId() }
  })

  app.get<{ Params: { id: string } }>('/api/jobs/:id', async (request, reply) => {
    const job = await getJobAsync(request.params.id)
    if (!job) return reply.code(404).send({ error: 'Job not found' })
    return job
  })

  app.post<{ Body: CreateJobInput }>('/api/jobs/trigger', async (request, reply) => {
    const { issueKey, summary, description, source, priority, preferredWorkerId, affinityTags } =
      request.body ?? ({} as CreateJobInput)
    if (!issueKey?.trim()) {
      return reply.code(400).send({ error: 'issueKey is required' })
    }
    const job = await createJob({
      issueKey: issueKey.trim(),
      summary,
      description,
      source: source ?? 'manual',
      priority: priority ?? 'high',
      preferredWorkerId,
      affinityTags
    })
    jobsCreated.inc({ tenant: getTenantId() })
    return reply.code(201).send(job)
  })

  app.post<{ Params: { id: string } }>('/api/jobs/:id/cancel', async (request, reply) => {
    const job = await cancelJob(request.params.id)
    if (!job) return reply.code(404).send({ error: 'Job not found or already completed' })
    return job
  })

  app.post<{ Params: { id: string } }>('/api/jobs/:id/retry', async (request, reply) => {
    const job = await retryJob(request.params.id)
    if (!job) return reply.code(404).send({ error: 'Job not found or not retryable' })
    return job
  })
}
