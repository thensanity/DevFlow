import { createServer, IncomingMessage, Server, ServerResponse } from 'http'
import { AppConfig, JiraIssue } from '@shared/types'

type WebhookHandler = (issueKey: string) => Promise<void>

export class WebhookService {
  private server: Server | null = null
  private receivedCount = 0
  private handler: WebhookHandler | null = null

  setHandler(handler: WebhookHandler): void {
    this.handler = handler
  }

  getStatus(config: AppConfig): { running: boolean; port: number; url: string; receivedCount: number } {
    return {
      running: this.server !== null,
      port: config.webhookPort,
      url: `http://localhost:${config.webhookPort}/webhook/jira`,
      receivedCount: this.receivedCount
    }
  }

  async start(config: AppConfig): Promise<void> {
    await this.stop()
    if (!config.webhookEnabled) return

    this.server = createServer((req, res) => void this.handleRequest(req, res, config))
    await new Promise<void>((resolve, reject) => {
      this.server!.listen(config.webhookPort, '127.0.0.1', () => resolve())
      this.server!.on('error', reject)
    })
  }

  async stop(): Promise<void> {
    if (!this.server) return
    await new Promise<void>((resolve) => {
      this.server!.close(() => resolve())
    })
    this.server = null
  }

  private async handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
    config: AppConfig
  ): Promise<void> {
    if (req.method !== 'POST' || req.url !== '/webhook/jira') {
      res.writeHead(404)
      res.end('Not found')
      return
    }

    if (config.webhookSecret) {
      const auth = req.headers['authorization'] ?? req.headers['x-devflow-secret']
      const expected = `Bearer ${config.webhookSecret}`
      if (auth !== expected && auth !== config.webhookSecret) {
        res.writeHead(401)
        res.end('Unauthorized')
        return
      }
    }

    const body = await readBody(req)
    this.receivedCount++

    try {
      const payload = JSON.parse(body) as {
        issue?: { key?: string }
        webhookEvent?: string
      }
      const issueKey = payload.issue?.key
      if (issueKey && this.handler) {
        await this.handler(issueKey)
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, issueKey }))
    } catch {
      res.writeHead(400)
      res.end('Invalid payload')
    }
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')))
    req.on('error', reject)
  })
}

export function parseWebhookIssue(body: string): JiraIssue | null {
  try {
    const data = JSON.parse(body) as {
      issue?: {
        key: string
        fields?: {
          summary?: string
          description?: unknown
          status?: { name: string }
          issuetype?: { name: string }
          priority?: { name: string }
          labels?: string[]
        }
      }
    }
    const issue = data.issue
    if (!issue?.key) return null
    return {
      key: issue.key,
      summary: issue.fields?.summary ?? '',
      description: typeof issue.fields?.description === 'string' ? issue.fields.description : '',
      status: issue.fields?.status?.name ?? '',
      issueType: issue.fields?.issuetype?.name ?? 'Task',
      priority: issue.fields?.priority?.name ?? 'Medium',
      labels: issue.fields?.labels ?? [],
      url: ''
    }
  } catch {
    return null
  }
}
