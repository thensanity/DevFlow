import { buildApp } from './app.js'
import { config, validateConfig } from './config.js'
import { startMaintenance, stopMaintenance } from './services/maintenance.service.js'
import { initEventBus } from './services/event-bus.js'
import { runMigrations } from './db/migrate.js'
import { connectRedis, closeRedis } from './db/redis.js'
import { closePool } from './db/pool.js'

async function main(): Promise<void> {
  await runMigrations()
  await connectRedis()
  await initEventBus()

  for (const w of validateConfig()) {
    console.warn(`[config] ${w}`)
  }

  const app = await buildApp({ logger: true })
  startMaintenance()

  const shutdown = async (signal: string) => {
    app.log.info(`${signal} received — shutting down`)
    stopMaintenance()
    await app.close()
    await closeRedis()
    await closePool()
    process.exit(0)
  }
  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))

  await app.listen({ port: config.port, host: config.host })
  console.log(`DevFlow server v1.3 listening on http://${config.host}:${config.port}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
