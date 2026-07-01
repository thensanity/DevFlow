import { FastifyInstance } from 'fastify'
import { config, validateConfig } from '../config.js'
import { countAllByStatusAsync } from '../store/job.store.js'
import { getAllOnlineWorkersAsync } from '../store/worker.store.js'
import { getLastStuckReleased } from '../services/maintenance.service.js'
import { usePostgres } from '../db/pool.js'
import { useRedis } from '../db/redis.js'
import { HealthDetail } from '../types.js'

const startedAt = Date.now()

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async (): Promise<HealthDetail> => {
    const counts = await countAllByStatusAsync()
    const workers = await getAllOnlineWorkersAsync()
    const warnings = validateConfig()
    const degraded = warnings.length > 0 || counts.pending > 50

    return {
      status: degraded ? 'degraded' : 'ok',
      service: 'devflow-agent-server',
      version: '1.2.0',
      storageDriver: usePostgres() ? 'postgres' : 'json',
      redisEnabled: useRedis(),
      multiTenant: config.multiTenant,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      timestamp: new Date().toISOString(),
      stats: {
        jobsTotal: Object.values(counts).reduce((a, b) => a + b, 0),
        jobsPending: counts.pending,
        jobsRunning: counts.claimed + counts.running,
        jobsCompleted: counts.completed,
        jobsFailed: counts.failed,
        jobsCancelled: counts.cancelled,
        workersOnline: workers.length,
        stuckJobsReleased: getLastStuckReleased()
      },
      warnings
    }
  })
}

export function getUptimeSeconds(): number {
  return Math.floor((Date.now() - startedAt) / 1000)
}
