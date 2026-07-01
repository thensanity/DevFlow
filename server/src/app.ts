import { FastifyInstance } from 'fastify'
import Fastify from 'fastify'
import cors from '@fastify/cors'
import rateLimit from '@fastify/rate-limit'
import jwt from '@fastify/jwt'
import { config, validateConfig } from './config.js'
import { ensureDataDir } from './store/persistence.js'
import { requireAuth } from './middleware/auth.js'
import { requireRole } from './middleware/rbac.js'
import { clearRequestContext } from './context.js'
import { healthRoutes, getUptimeSeconds } from './routes/health.js'
import { webhookRoutes } from './routes/webhooks.js'
import { jobRoutes } from './routes/jobs.js'
import { workerRoutes } from './routes/worker.js'
import { adminRoutes } from './routes/admin.js'
import { eventRoutes } from './routes/events.js'
import { authRoutes } from './routes/auth.js'
import { tenantRoutes } from './routes/tenants.js'
import { metricsRoutes, jobsPending, workersOnline } from './routes/metrics.js'
import { countByStatusAsync } from './store/job.store.js'
import { getOnlineWorkersAsync } from './store/worker.store.js'
import { getLastStuckReleased } from './services/maintenance.service.js'
import { usePostgres } from './db/pool.js'

async function buildStats() {
  const counts = await countByStatusAsync()
  const workers = await getOnlineWorkersAsync()
  const ctx = (await import('./context.js')).getTenantId()

  jobsPending.set({ tenant: ctx }, counts.pending)
  workersOnline.set({ tenant: ctx }, workers.length)

  return {
    jobsTotal: Object.values(counts).reduce((a, b) => a + b, 0),
    jobsPending: counts.pending,
    jobsRunning: counts.claimed + counts.running,
    jobsCompleted: counts.completed,
    jobsFailed: counts.failed,
    jobsCancelled: counts.cancelled,
    workersOnline: workers.length,
    stuckJobsReleased: getLastStuckReleased(),
    workers,
    uptimeSeconds: getUptimeSeconds(),
    tenantId: ctx
  }
}

export async function buildApp(options?: { logger?: boolean }): Promise<FastifyInstance> {
  if (!usePostgres()) ensureDataDir(config.dataDir)

  for (const w of validateConfig()) {
    if (options?.logger !== false) console.warn(`[config] ${w}`)
  }

  const app = Fastify({ logger: options?.logger ?? false })

  await app.register(jwt, { secret: config.jwtSecret })

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    try {
      ;(req as typeof req & { rawBody: string }).rawBody = body as string
      done(null, JSON.parse(body as string))
    } catch (err) {
      done(err as Error, undefined)
    }
  })

  await app.register(cors, {
    origin: config.corsOrigins.includes('*') ? true : config.corsOrigins
  })

  await app.register(rateLimit, {
    max: config.rateLimitMax,
    timeWindow: config.rateLimitWindowMs
  })

  await app.register(healthRoutes)
  await app.register(metricsRoutes)
  await app.register(authRoutes)

  await app.register(async (webhookApp) => {
    await webhookApp.register(rateLimit, { max: 30, timeWindow: 60_000 })
    await webhookApp.register(webhookRoutes)
  })

  await app.register(async (protectedApp) => {
    protectedApp.addHook('preHandler', requireAuth)
    protectedApp.addHook('onResponse', () => clearRequestContext())

    await protectedApp.register(async (workerApp) => {
      workerApp.addHook('preHandler', requireRole('admin', 'worker'))
      await workerApp.register(workerRoutes)
    })

    await protectedApp.register(async (adminApp) => {
      adminApp.addHook('preHandler', requireRole('admin'))
      await adminApp.register(tenantRoutes)
      await adminApp.register(jobRoutes)
      await adminApp.register(adminRoutes)
      await adminApp.register(eventRoutes)
      adminApp.get('/api/stats', async () => buildStats())
    })
  })

  app.get('/', async () => ({
    name: 'DevFlow Agent Server',
    version: '1.3.0',
    features: ['jwt', 'multi-tenant', 'worker-affinity', 'hmac-webhooks', 'sse', 'prometheus']
  }))

  return app
}
