import { FastifyInstance } from 'fastify'
import { Registry, Counter, Gauge, collectDefaultMetrics } from 'prom-client'
import { config } from '../config.js'

const registry = new Registry()
collectDefaultMetrics({ register: registry })

export const jobsCreated = new Counter({
  name: 'devflow_jobs_created_total',
  help: 'Total jobs created',
  labelNames: ['tenant'],
  registers: [registry]
})

export const jobsCompleted = new Counter({
  name: 'devflow_jobs_completed_total',
  help: 'Total jobs completed successfully',
  labelNames: ['tenant'],
  registers: [registry]
})

export const jobsFailed = new Counter({
  name: 'devflow_jobs_failed_total',
  help: 'Total jobs failed',
  labelNames: ['tenant'],
  registers: [registry]
})

export const webhooksReceived = new Counter({
  name: 'devflow_webhooks_received_total',
  help: 'Total Jira webhooks received',
  labelNames: ['tenant', 'status'],
  registers: [registry]
})

export const jobsPending = new Gauge({
  name: 'devflow_jobs_pending',
  help: 'Current pending jobs',
  labelNames: ['tenant'],
  registers: [registry]
})

export const workersOnline = new Gauge({
  name: 'devflow_workers_online',
  help: 'Current online workers',
  labelNames: ['tenant'],
  registers: [registry]
})

export async function metricsRoutes(app: FastifyInstance): Promise<void> {
  if (!config.metricsEnabled) return

  app.get('/metrics', async (request, reply) => {
    if (config.metricsApiKey) {
      const auth = request.headers.authorization
      const token = auth?.startsWith('Bearer ') ? auth.slice(7) : auth
      if (token !== config.metricsApiKey) {
        return reply.code(401).send('Unauthorized')
      }
    }
    reply.header('Content-Type', registry.contentType)
    return registry.metrics()
  })
}

export { registry }
