import { FastifyInstance } from 'fastify'
import { cleanupOldJobs, releaseStuckJobs } from '../store/job.store.js'
import { readAuditLog, audit } from '../store/audit.store.js'
import { getLastStuckReleased } from '../services/maintenance.service.js'

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/admin/release-stuck', async () => {
    const released = await releaseStuckJobs()
    await audit('admin', 'release_stuck', { detail: `${released} jobs` })
    return { released, totalStuckReleased: getLastStuckReleased() }
  })

  app.post('/api/admin/cleanup', async () => {
    const removed = await cleanupOldJobs()
    await audit('admin', 'cleanup', { detail: `${removed} jobs removed` })
    return { removed }
  })

  app.get('/api/admin/audit', async (request) => {
    const query = request.query as { limit?: string }
    const limit = Math.min(Number(query.limit ?? 100), 500)
    return { entries: await readAuditLog(limit) }
  })
}
