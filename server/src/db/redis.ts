import { Redis } from 'ioredis'
import { config } from '../config.js'

let redis: Redis | null = null

export function getRedis(): Redis | null {
  if (!config.redisUrl) return null
  if (!redis) {
    redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 3, lazyConnect: true })
    redis.on('error', (err: Error) => console.error('[redis]', err.message))
  }
  return redis
}

export async function connectRedis(): Promise<void> {
  const client = getRedis()
  if (!client) return
  if (client.status === 'wait') await client.connect()
}

export async function closeRedis(): Promise<void> {
  if (redis) {
    await redis.quit()
    redis = null
  }
}

export function useRedis(): boolean {
  return !!config.redisUrl
}
