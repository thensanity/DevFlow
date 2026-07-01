import { config } from '../config.js'
import { withContext } from '../context.js'
import { cleanupOldJobs, releaseStuckJobs } from '../store/job.store.js'
import { audit } from '../store/audit.store.js'
import { emitEvent } from './event-bus.js'

let timer: ReturnType<typeof setInterval> | null = null
let lastStuckReleased = 0

function tenantIds(): string[] {
  const ids = Object.keys(config.tenants)
  if (!ids.includes(config.defaultTenantId)) ids.unshift(config.defaultTenantId)
  return [...new Set(ids)]
}

export function startMaintenance(): void {
  stopMaintenance()
  void runMaintenance()
  timer = setInterval(() => void runMaintenance(), config.maintenanceIntervalMs)
}

export function stopMaintenance(): void {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

async function runMaintenance(): Promise<void> {
  for (const tenantId of tenantIds()) {
    await withContext({ tenantId, role: 'admin', authMethod: 'api_key' }, async () => {
      const stuck = await releaseStuckJobs()
      if (stuck > 0) {
        lastStuckReleased += stuck
        await audit('system', 'maintenance', { detail: `Released ${stuck} stuck job(s)` })
        emitEvent({
          type: 'maintenance',
          tenantId,
          message: `Released ${stuck} stuck job(s)`,
          timestamp: new Date().toISOString()
        })
      }
      const cleaned = await cleanupOldJobs()
      if (cleaned > 0) {
        await audit('system', 'cleanup', { detail: `Removed ${cleaned} old job(s)` })
      }
    })
  }
}

export function getLastStuckReleased(): number {
  return lastStuckReleased
}
