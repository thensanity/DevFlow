import { readFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { config } from '../config.js'
import { getPool, usePostgres } from './pool.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

export async function runMigrations(): Promise<void> {
  if (!usePostgres()) return
  const pool = getPool()
  const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf-8')
  await pool.query(schema)

  for (const [slug, meta] of Object.entries(config.tenants)) {
    await pool.query(
      `INSERT INTO tenants (id, slug, name) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`,
      [slug, slug, meta.name ?? slug]
    )
  }

  if (!config.tenants[config.defaultTenantId]) {
    await pool.query(
      `INSERT INTO tenants (id, slug, name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [config.defaultTenantId, config.defaultTenantId, 'Default']
    )
  }
}
