import { FastifyInstance } from 'fastify'
import { subscribe, filterEventForTenant } from '../services/event-bus.js'
import { getContext } from '../context.js'

export async function eventRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/events/stream', async (request, reply) => {
    const tenantId = getContext().tenantId

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    })

    const send = (data: unknown): void => {
      reply.raw.write(`data: ${JSON.stringify(data)}\n\n`)
    }

    send({ type: 'connected', tenantId, timestamp: new Date().toISOString() })

    const unsub = subscribe((event) => {
      if (filterEventForTenant(event, tenantId)) send(event)
    })

    const keepalive = setInterval(() => {
      reply.raw.write(': keepalive\n\n')
    }, 25_000)

    request.raw.on('close', () => {
      clearInterval(keepalive)
      unsub()
    })
  })
}
