import { createHmac, timingSafeEqual } from 'crypto'
import { FastifyReply, FastifyRequest } from 'fastify'
import {
  config,
  resolveTenantApiKey,
  resolveTenantWebhookSecret
} from '../config.js'
import { RequestContext, setRequestContext } from '../context.js'

declare module 'fastify' {
  interface FastifyRequest {
    tenantContext?: RequestContext
  }
}

function extractBearer(request: FastifyRequest): string | undefined {
  const header = request.headers.authorization
  if (header?.startsWith('Bearer ')) return header.slice(7)
  return header
}

export function resolveTenantFromRequest(request: FastifyRequest): string {
  const header = request.headers['x-devflow-tenant'] as string | undefined
  const query = (request.query as { tenant?: string })?.tenant
  const params = (request.params as { tenant?: string })?.tenant
  return header ?? query ?? params ?? config.defaultTenantId
}

function validateApiKeyForTenant(token: string, tenantId: string): boolean {
  const tenantKey = resolveTenantApiKey(tenantId)
  if (tenantKey && token === tenantKey) return true
  if (tenantId === config.defaultTenantId && token === config.apiKey) return true
  if (!config.multiTenant && token === config.apiKey) return true
  return false
}

export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const tenantId = resolveTenantFromRequest(request)
  const token = extractBearer(request)

  if (!token) {
    return reply.code(401).send({ error: 'Unauthorized — missing credentials' })
  }

  if (token.startsWith('eyJ')) {
    try {
      const payload = await request.server.jwt.verify<{ tenantId: string; role: 'admin' | 'worker' }>(
        token
      )
      request.tenantContext = {
        tenantId: payload.tenantId ?? tenantId,
        role: payload.role ?? 'admin',
        authMethod: 'jwt'
      }
      setRequestContext(request.tenantContext)
      return
    } catch {
      return reply.code(401).send({ error: 'Invalid or expired JWT' })
    }
  }

  if (!validateApiKeyForTenant(token, tenantId)) {
    return reply.code(401).send({ error: 'Unauthorized — invalid API key' })
  }

  request.tenantContext = {
    tenantId,
    role: 'admin',
    authMethod: 'api_key'
  }
  setRequestContext(request.tenantContext)
}

export function verifyWebhookAuth(request: FastifyRequest): {
  ok: boolean
  tenantId: string
  reason?: string
} {
  const tenantId = resolveTenantFromRequest(request)
  const secret = resolveTenantWebhookSecret(tenantId)
  if (!secret) return { ok: false, tenantId, reason: 'unknown tenant' }

  const auth = request.headers.authorization
  const secretHeader = request.headers['x-devflow-secret'] as string | undefined
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : auth

  if (token !== secret && secretHeader !== secret) {
    return { ok: false, tenantId, reason: 'invalid secret' }
  }

  if (config.webhookHmacRequired || request.headers['x-devflow-signature']) {
    const sig = request.headers['x-devflow-signature'] as string | undefined
    if (!sig) return { ok: false, tenantId, reason: 'missing HMAC signature' }
    const rawBody = (request as FastifyRequest & { rawBody?: string }).rawBody ?? JSON.stringify(request.body)
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex')
    const provided = sig.replace(/^sha256=/, '')
    try {
      const a = Buffer.from(expected, 'hex')
      const b = Buffer.from(provided, 'hex')
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        return { ok: false, tenantId, reason: 'invalid HMAC signature' }
      }
    } catch {
      return { ok: false, tenantId, reason: 'invalid HMAC signature' }
    }
  }

  return { ok: true, tenantId }
}

export function verifyWebhookSecret(request: FastifyRequest): boolean {
  return verifyWebhookAuth(request).ok
}
