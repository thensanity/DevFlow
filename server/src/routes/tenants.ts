import { FastifyInstance } from 'fastify'
import { config } from '../config.js'
import { TenantInfo } from '../types.js'

export async function tenantRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/tenants', async (): Promise<{ tenants: TenantInfo[] }> => {
    const tenants: TenantInfo[] = Object.entries(config.tenants).map(([slug, meta]) => ({
      id: slug,
      slug,
      name: meta.name ?? slug
    }))
    if (!tenants.find((t) => t.id === config.defaultTenantId)) {
      tenants.unshift({
        id: config.defaultTenantId,
        slug: config.defaultTenantId,
        name: 'Default'
      })
    }
    return { tenants }
  })

  app.get<{ Params: { id: string } }>('/api/tenants/:id', async (request, reply) => {
    const meta = config.tenants[request.params.id]
    if (!meta && request.params.id !== config.defaultTenantId) {
      return reply.code(404).send({ error: 'Tenant not found' })
    }
    return {
      id: request.params.id,
      slug: request.params.id,
      name: meta?.name ?? request.params.id
    } satisfies TenantInfo
  })
}
