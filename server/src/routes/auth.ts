import { FastifyInstance } from 'fastify'
import { config, resolveTenantApiKey } from '../config.js'
import { audit } from '../store/audit.store.js'
import { withContext } from '../context.js'
import { AuthTokenResponse } from '../types.js'

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post<{
    Body: { apiKey?: string; tenantId?: string; role?: 'admin' | 'worker' }
  }>('/api/auth/token', async (request, reply) => {
    const { apiKey, tenantId = config.defaultTenantId, role = 'admin' } = request.body ?? {}
    if (!apiKey) return reply.code(400).send({ error: 'apiKey is required' })

    const expected = resolveTenantApiKey(tenantId)
    const valid =
      apiKey === expected ||
      (tenantId === config.defaultTenantId && apiKey === config.apiKey) ||
      (!config.multiTenant && apiKey === config.apiKey)

    if (!valid) {
      return reply.code(401).send({ error: 'Invalid API key for tenant' })
    }

    const token = await reply.jwtSign({ tenantId, role }, { expiresIn: config.jwtExpiresIn })

    await withContext({ tenantId, role, authMethod: 'api_key' }, () =>
      audit('auth', 'token_issued', { detail: role })
    )

    const response: AuthTokenResponse = {
      token,
      expiresIn: config.jwtExpiresIn,
      tenantId,
      role
    }
    return response
  })
}
