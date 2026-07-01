import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const testDir = mkdtempSync(join(tmpdir(), 'devflow-int-'))
process.env.DATA_DIR = testDir
process.env.API_KEY = 'integration-test-key'
process.env.WEBHOOK_SECRET = 'integration-webhook-secret'
process.env.JWT_SECRET = 'integration-jwt-secret'
process.env.STORAGE_DRIVER = 'json'
process.env.NODE_ENV = 'test'
process.env.RATE_LIMIT_MAX = '10000'

const auth = { authorization: 'Bearer integration-test-key' }

describe('API integration', () => {
  let app: Awaited<ReturnType<typeof import('../app.js').buildApp>>

  beforeAll(async () => {
    const { buildApp } = await import('../app.js')
    app = await buildApp({ logger: false })
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
    rmSync(testDir, { recursive: true, force: true })
  })

  it('GET /health returns ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.status).toMatch(/ok|degraded/)
    expect(body.service).toBe('devflow-agent-server')
  })

  it('rejects protected routes without auth', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/jobs' })
    expect(res.statusCode).toBe(401)
  })

  it('POST /api/jobs/trigger creates a job', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/jobs/trigger',
      headers: auth,
      payload: { issueKey: 'INT-1', source: 'manual' }
    })
    expect(res.statusCode).toBe(201)
    expect(res.json().issueKey).toBe('INT-1')
    expect(res.json().status).toBe('pending')
  })

  it('worker registers and claims affinity-matched job only', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/worker/register',
      headers: auth,
      payload: { machineId: 'drain-worker', hostname: 'test', version: '1.0.0' }
    })
    const drain = await app.inject({
      method: 'GET',
      url: '/api/worker/jobs/next?machineId=drain-worker',
      headers: auth
    })
    if (drain.statusCode === 200) {
      await app.inject({
        method: 'POST',
        url: `/api/worker/jobs/${drain.json().id}/complete`,
        headers: auth,
        payload: { success: true }
      })
    }

    await app.inject({
      method: 'POST',
      url: '/api/jobs/trigger',
      headers: auth,
      payload: {
        issueKey: 'INT-GPU',
        preferredWorkerId: 'gpu-worker',
        affinityTags: ['gpu']
      }
    })

    await app.inject({
      method: 'POST',
      url: '/api/jobs/trigger',
      headers: auth,
      payload: { issueKey: 'INT-OPEN' }
    })

    await app.inject({
      method: 'POST',
      url: '/api/worker/register',
      headers: auth,
      payload: {
        machineId: 'generic-worker',
        hostname: 'test',
        version: '1.0.0',
        tags: ['default']
      }
    })

    const claim = await app.inject({
      method: 'GET',
      url: '/api/worker/jobs/next?machineId=generic-worker',
      headers: auth
    })
    expect(claim.statusCode).toBe(200)
    expect(claim.json().issueKey).toBe('INT-OPEN')

    await app.inject({
      method: 'POST',
      url: '/api/worker/register',
      headers: auth,
      payload: {
        machineId: 'gpu-worker',
        hostname: 'gpu',
        version: '1.0.0',
        tags: ['gpu']
      }
    })

    const gpuClaim = await app.inject({
      method: 'GET',
      url: '/api/worker/jobs/next?machineId=gpu-worker',
      headers: auth
    })
    expect(gpuClaim.statusCode).toBe(200)
    expect(gpuClaim.json().issueKey).toBe('INT-GPU')
  })

  it('POST /api/auth/token returns JWT', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/token',
      payload: { apiKey: 'integration-test-key', tenantId: 'default', role: 'admin' }
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().token).toMatch(/^eyJ/)
  })

  it('worker JWT cannot access admin job trigger', async () => {
    const tokenRes = await app.inject({
      method: 'POST',
      url: '/api/auth/token',
      payload: { apiKey: 'integration-test-key', tenantId: 'default', role: 'worker' }
    })
    const token = tokenRes.json().token as string
    const res = await app.inject({
      method: 'POST',
      url: '/api/jobs/trigger',
      headers: { authorization: `Bearer ${token}` },
      payload: { issueKey: 'INT-FORBID' }
    })
    expect(res.statusCode).toBe(403)
  })

  it('webhook deduplicates identical events', async () => {
    const payload = {
      webhookEvent: 'jira:issue_created',
      issue: { key: 'WH-1', fields: { summary: 'Webhook test' } }
    }
    const headers = {
      authorization: 'Bearer integration-webhook-secret',
      'content-type': 'application/json'
    }
    const first = await app.inject({ method: 'POST', url: '/webhooks/jira', headers, payload })
    const second = await app.inject({ method: 'POST', url: '/webhooks/jira', headers, payload })
    expect(first.statusCode).toBe(202)
    expect(second.statusCode).toBe(200)
    expect(second.json().deduplicated).toBe(true)
  })
})
