import { FastifyInstance } from 'fastify'
import { verifyWebhookAuth } from '../middleware/auth.js'
import { createJob } from '../store/job.store.js'
import { audit, isDuplicateWebhook } from '../store/audit.store.js'
import { withContext } from '../context.js'
import { webhooksReceived } from './metrics.js'

function extractIssue(payload: unknown): {
  key: string
  summary: string
  description: string
  eventId?: string
} | null {
  if (!payload || typeof payload !== 'object') return null
  const data = payload as {
    webhookEvent?: string
    issue?: {
      key?: string
      fields?: { summary?: string; description?: unknown }
    }
  }
  const key = data.issue?.key
  if (!key) return null
  let description = ''
  const desc = data.issue?.fields?.description
  if (typeof desc === 'string') description = desc
  return {
    key,
    summary: data.issue?.fields?.summary ?? key,
    description,
    eventId: data.webhookEvent ? `${data.webhookEvent}:${key}` : undefined
  }
}

async function handleJiraWebhook(
  request: import('fastify').FastifyRequest,
  reply: import('fastify').FastifyReply
): Promise<unknown> {
  const auth = verifyWebhookAuth(request)
  if (!auth.ok) {
    await withContext({ tenantId: auth.tenantId, role: 'admin', authMethod: 'webhook' }, () =>
      audit('webhook', 'rejected', { detail: auth.reason ?? 'invalid secret' })
    )
    webhooksReceived.inc({ tenant: auth.tenantId, status: 'rejected' })
    return reply.code(401).send({ error: 'Webhook authentication failed', reason: auth.reason })
  }

  return withContext({ tenantId: auth.tenantId, role: 'admin', authMethod: 'webhook' }, async () => {
    const issue = extractIssue(request.body)
    if (!issue) {
      webhooksReceived.inc({ tenant: auth.tenantId, status: 'invalid' })
      return reply.code(400).send({ error: 'No issue key in webhook payload' })
    }

    if (await isDuplicateWebhook(issue.key, issue.eventId)) {
      await audit('webhook', 'deduplicated', { issueKey: issue.key })
      webhooksReceived.inc({ tenant: auth.tenantId, status: 'deduplicated' })
      return reply.code(200).send({ ok: true, deduplicated: true, issueKey: issue.key })
    }

    const job = await createJob({
      issueKey: issue.key,
      summary: issue.summary,
      description: issue.description,
      source: 'webhook',
      priority: 'normal',
      webhookEventId: issue.eventId
    })

    await audit('webhook', 'accepted', { issueKey: issue.key, jobId: job.id })
    webhooksReceived.inc({ tenant: auth.tenantId, status: 'accepted' })

    return reply.code(202).send({
      ok: true,
      jobId: job.id,
      issueKey: job.issueKey,
      tenantId: auth.tenantId,
      status: job.status,
      message: 'Job queued for desktop worker'
    })
  })
}

export async function webhookRoutes(app: FastifyInstance): Promise<void> {
  app.post('/webhooks/jira', handleJiraWebhook)
  app.post('/webhooks/jira/:tenant', handleJiraWebhook)
}
