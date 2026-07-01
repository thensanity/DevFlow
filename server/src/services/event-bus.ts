import { ServerEvent } from '../types.js'
import { getRedis } from '../db/redis.js'
import { config } from '../config.js'

type Listener = (event: ServerEvent) => void

const listeners = new Set<Listener>()
const CHANNEL = 'devflow:events'

let redisSubscribed = false

export function emitEvent(event: ServerEvent): void {
  for (const fn of listeners) {
    try {
      fn(event)
    } catch {
      // ignore
    }
  }

  const redis = getRedis()
  if (redis) {
    void redis.publish(CHANNEL, JSON.stringify(event))
  }
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export async function initEventBus(): Promise<void> {
  const redis = getRedis()
  if (!redis || redisSubscribed) return

  const sub = redis.duplicate()
  await sub.connect()
  await sub.subscribe(CHANNEL)
  sub.on('message', (_channel: string, message: string) => {
    try {
      const event = JSON.parse(message) as ServerEvent
      for (const fn of listeners) {
        try {
          fn(event)
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore bad messages
    }
  })
  redisSubscribed = true
  console.log('[events] Redis pub/sub enabled')
}

export function filterEventForTenant(event: ServerEvent, tenantId: string): boolean {
  if (!event.tenantId) return tenantId === config.defaultTenantId
  return event.tenantId === tenantId
}
