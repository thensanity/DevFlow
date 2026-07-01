import { randomUUID } from 'crypto'
import { getRedis } from '../db/redis.js'

const LOCK_PREFIX = 'devflow:lock:'

let chain: Promise<void> = Promise.resolve()

async function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function withRedisLock<T>(key: string, fn: () => T | Promise<T>): Promise<T> {
  const redis = getRedis()
  if (!redis) throw new Error('Redis not configured')
  const lockKey = LOCK_PREFIX + key
  const token = randomUUID()
  for (let i = 0; i < 200; i++) {
    const ok = await redis.set(lockKey, token, 'PX', 15_000, 'NX')
    if (ok === 'OK') break
    await sleep(25)
  }
  try {
    return await fn()
  } finally {
    const script = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`
    await redis.eval(script, 1, lockKey, token)
  }
}

/** Serialize store writes — in-process chain or Redis distributed lock. */
export async function withStoreLock<T>(fn: () => T | Promise<T>, lockKey = 'global'): Promise<T> {
  const redis = getRedis()
  if (redis) return withRedisLock(lockKey, fn)

  const prev = chain
  let release!: () => void
  chain = new Promise((resolve) => {
    release = resolve
  })
  await prev
  try {
    return await fn()
  } finally {
    release()
  }
}
