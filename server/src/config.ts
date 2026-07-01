import { config as loadEnv } from 'dotenv'

loadEnv()

const nodeEnv = process.env.NODE_ENV ?? 'development'

function parseTenants(): Record<string, { apiKey?: string; webhookSecret?: string; name?: string }> {
  const map: Record<string, { apiKey?: string; webhookSecret?: string; name?: string }> = {}
  const raw = process.env.TENANTS ?? 'default'
  for (const slug of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    const envPrefix = `TENANT_${slug.toUpperCase().replace(/-/g, '_')}`
    map[slug] = {
      name: process.env[`${envPrefix}_NAME`] ?? slug,
      apiKey: process.env[`${envPrefix}_API_KEY`],
      webhookSecret: process.env[`${envPrefix}_WEBHOOK_SECRET`]
    }
  }
  return map
}

export const config = {
  port: Number(process.env.PORT ?? 8787),
  host: process.env.HOST ?? '0.0.0.0',
  nodeEnv,
  isProduction: nodeEnv === 'production',
  apiKey: process.env.API_KEY ?? 'devflow_change_me_in_production',
  webhookSecret: process.env.WEBHOOK_SECRET ?? 'devflow_webhook_secret',
  corsOrigins: (process.env.CORS_ORIGINS ?? '*').split(',').map((s) => s.trim()),
  dataDir: process.env.DATA_DIR ?? './data',
  jobLeaseMinutes: Number(process.env.JOB_LEASE_MINUTES ?? 45),
  maxJobRetries: Number(process.env.MAX_JOB_RETRIES ?? 2),
  jobRetentionDays: Number(process.env.JOB_RETENTION_DAYS ?? 30),
  webhookDedupMinutes: Number(process.env.WEBHOOK_DEDUP_MINUTES ?? 5),
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX ?? 120),
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60_000),
  slackWebhookUrl: process.env.SLACK_WEBHOOK_URL ?? '',
  discordWebhookUrl: process.env.DISCORD_WEBHOOK_URL ?? '',
  notifyOnJobComplete: process.env.NOTIFY_ON_JOB_COMPLETE !== 'false',
  notifyOnJobFail: process.env.NOTIFY_ON_JOB_FAIL !== 'false',
  maintenanceIntervalMs: Number(process.env.MAINTENANCE_INTERVAL_MS ?? 60_000),
  // v1.2
  storageDriver: (process.env.STORAGE_DRIVER ?? 'json') as 'json' | 'postgres',
  databaseUrl: process.env.DATABASE_URL ?? '',
  redisUrl: process.env.REDIS_URL ?? '',
  defaultTenantId: process.env.DEFAULT_TENANT_ID ?? 'default',
  multiTenant: process.env.MULTI_TENANT === 'true',
  tenants: parseTenants(),
  jwtSecret: process.env.JWT_SECRET ?? process.env.API_KEY ?? 'devflow_jwt_secret_change_me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '24h',
  webhookHmacRequired: process.env.WEBHOOK_HMAC_REQUIRED === 'true',
  metricsEnabled: process.env.METRICS_ENABLED !== 'false',
  metricsApiKey: process.env.METRICS_API_KEY ?? ''
}

export function validateConfig(): string[] {
  const warnings: string[] = []
  if (config.isProduction) {
    if (config.apiKey === 'devflow_change_me_in_production') {
      warnings.push('API_KEY is still the default — change before production')
    }
    if (config.webhookSecret === 'devflow_webhook_secret') {
      warnings.push('WEBHOOK_SECRET is still the default — change before production')
    }
    if (config.jwtSecret === 'devflow_jwt_secret_change_me' || config.jwtSecret === config.apiKey) {
      warnings.push('Set a dedicated JWT_SECRET in production')
    }
    if (config.corsOrigins.includes('*')) {
      warnings.push('CORS_ORIGINS is * — restrict in production')
    }
    if (config.storageDriver === 'postgres' && !config.databaseUrl) {
      warnings.push('STORAGE_DRIVER=postgres but DATABASE_URL is missing')
    }
  }
  return warnings
}

export function resolveTenantApiKey(tenantId: string): string | undefined {
  const t = config.tenants[tenantId]
  if (t?.apiKey) return t.apiKey
  if (tenantId === config.defaultTenantId) return config.apiKey
  return undefined
}

export function resolveTenantWebhookSecret(tenantId: string): string | undefined {
  const t = config.tenants[tenantId]
  if (t?.webhookSecret) return t.webhookSecret
  if (tenantId === config.defaultTenantId) return config.webhookSecret
  return undefined
}
