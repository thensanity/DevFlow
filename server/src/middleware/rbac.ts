import { FastifyReply, FastifyRequest } from 'fastify'
import { AuthRole, getContext } from '../context.js'

export function requireRole(...roles: AuthRole[]) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const ctx = request.tenantContext ?? getContext()
    if (!roles.includes(ctx.role)) {
      return reply.code(403).send({ error: 'Forbidden — insufficient role', required: roles })
    }
  }
}
