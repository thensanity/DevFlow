import pg from 'pg'
import { config } from '../config.js'

const { Pool } = pg

let pool: pg.Pool | null = null

export function getPool(): pg.Pool {
  if (!pool) {
    if (!config.databaseUrl) throw new Error('DATABASE_URL is required for postgres storage')
    pool = new Pool({ connectionString: config.databaseUrl, max: 20 })
  }
  return pool
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end()
    pool = null
  }
}

export function usePostgres(): boolean {
  return config.storageDriver === 'postgres' && !!config.databaseUrl
}
