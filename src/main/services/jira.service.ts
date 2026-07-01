import axios, { AxiosInstance } from 'axios'
import { AppConfig, CreateTicketInput, JiraIssue } from '@shared/types'
import { withRetry } from '@main/utils/retry'

interface JiraSearchResponse {
  issues: Array<{
    key: string
    fields: {
      summary: string
      description?: unknown
      status: { name: string }
      issuetype: { name: string }
      priority?: { name: string }
      assignee?: { displayName: string }
      labels?: string[]
    }
  }>
}

function extractDescription(description: unknown): string {
  if (!description) return ''
  if (typeof description === 'string') return description
  if (typeof description === 'object' && description !== null) {
    const doc = description as { content?: Array<{ content?: Array<{ text?: string }> }> }
    const parts: string[] = []
    for (const block of doc.content ?? []) {
      for (const inline of block.content ?? []) {
        if (inline.text) parts.push(inline.text)
      }
    }
    return parts.join('\n')
  }
  return JSON.stringify(description)
}

function extractCommentBody(body: unknown): string {
  return extractDescription(body)
}

export class JiraService {
  private client: AxiosInstance
  private config: AppConfig

  constructor(config: AppConfig) {
    this.config = config
    const auth = Buffer.from(`${config.jiraEmail}:${config.jiraApiToken}`).toString('base64')
    this.client = axios.create({
      baseURL: `${config.jiraBaseUrl.replace(/\/$/, '')}/rest/api/3`,
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      timeout: 30000
    })
  }

  private retryOpts(label: string) {
    return { attempts: this.config.apiRetryAttempts, label }
  }

  private resolvedJql(): string {
    return this.config.jiraJql.replace(/\{projectKey\}/g, this.config.jiraProjectKey)
  }

  async testConnection(): Promise<boolean> {
    await withRetry(() => this.client.get('/myself'), this.retryOpts('Jira'))
    return true
  }

  async fetchPendingIssues(maxResults = 20): Promise<JiraIssue[]> {
    const jql = this.resolvedJql()
    const { data } = await withRetry(
      () =>
        this.client.post<JiraSearchResponse>('/search', {
          jql,
          maxResults,
          fields: ['summary', 'description', 'status', 'issuetype', 'priority', 'assignee', 'labels']
        }),
      this.retryOpts('Jira search')
    )

    return data.issues.map((issue) => this.mapIssue(issue))
  }

  private mapIssue(issue: JiraSearchResponse['issues'][0]): JiraIssue {
    return {
      key: issue.key,
      summary: issue.fields.summary,
      description: extractDescription(issue.fields.description),
      status: issue.fields.status.name,
      issueType: issue.fields.issuetype.name,
      priority: issue.fields.priority?.name ?? 'Medium',
      assignee: issue.fields.assignee?.displayName,
      labels: issue.fields.labels ?? [],
      url: `${this.config.jiraBaseUrl.replace(/\/$/, '')}/browse/${issue.key}`
    }
  }

  async getIssue(key: string): Promise<JiraIssue> {
    const { data } = await withRetry(
      () =>
        this.client.get(`/issue/${key}`, {
          params: { fields: 'summary,description,status,issuetype,priority,assignee,labels' }
        }),
      this.retryOpts('Jira get issue')
    )
    return {
      key: data.key,
      summary: data.fields.summary,
      description: extractDescription(data.fields.description),
      status: data.fields.status.name,
      issueType: data.fields.issuetype.name,
      priority: data.fields.priority?.name ?? 'Medium',
      assignee: data.fields.assignee?.displayName,
      labels: data.fields.labels ?? [],
      url: `${this.config.jiraBaseUrl.replace(/\/$/, '')}/browse/${data.key}`
    }
  }

  async enrichWithComments(issue: JiraIssue): Promise<string> {
    if (!this.config.enrichFromJiraComments) return issue.description

    try {
      const { data } = await withRetry(
        () =>
          this.client.get(`/issue/${issue.key}/comment`, {
            params: { maxResults: 10, orderBy: '-created' }
          }),
        this.retryOpts('Jira comments')
      )
      const comments = (data.comments ?? [])
        .slice(0, 5)
        .map((c: { author?: { displayName?: string }; body?: unknown }) => {
          const author = c.author?.displayName ?? 'Unknown'
          const text = extractCommentBody(c.body)
          return `[${author}]: ${text}`
        })
        .filter((t: string) => t.length > 5)

      if (comments.length === 0) return issue.description
      return [issue.description, '', '--- Recent Jira Comments ---', ...comments].join('\n')
    } catch {
      return issue.description
    }
  }

  async createTicket(input: CreateTicketInput): Promise<JiraIssue> {
    const body = {
      fields: {
        project: { key: this.config.jiraProjectKey },
        summary: input.summary,
        description: {
          type: 'doc',
          version: 1,
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: input.description }]
            }
          ]
        },
        issuetype: { name: input.issueType ?? 'Task' },
        labels: [...(input.labels ?? []), 'devflow-agent']
      }
    }

    const { data } = await withRetry(() => this.client.post('/issue', body), this.retryOpts('Jira create'))
    return this.getIssue(data.key)
  }

  async addComment(issueKey: string, body: string): Promise<void> {
    await withRetry(
      () =>
        this.client.post(`/issue/${issueKey}/comment`, {
          body: {
            type: 'doc',
            version: 1,
            content: [{ type: 'paragraph', content: [{ type: 'text', text: body }] }]
          }
        }),
      this.retryOpts('Jira comment')
    )
  }

  async transitionToInProgress(issueKey: string): Promise<void> {
    const { data } = await withRetry(
      () => this.client.get(`/issue/${issueKey}/transitions`),
      this.retryOpts('Jira transitions')
    )
    const target = data.transitions.find((t: { name: string }) =>
      /in progress|doing|development|start/i.test(t.name)
    )
    if (target) {
      await withRetry(
        () =>
          this.client.post(`/issue/${issueKey}/transitions`, {
            transition: { id: target.id }
          }),
        this.retryOpts('Jira transition')
      )
    }
  }

  async transitionToDone(issueKey: string): Promise<void> {
    const { data } = await withRetry(
      () => this.client.get(`/issue/${issueKey}/transitions`),
      this.retryOpts('Jira transitions')
    )
    const target = data.transitions.find((t: { name: string }) =>
      /done|complete|resolved|closed/i.test(t.name)
    )
    if (target) {
      await withRetry(
        () =>
          this.client.post(`/issue/${issueKey}/transitions`, {
            transition: { id: target.id }
          }),
        this.retryOpts('Jira transition')
      )
    }
  }
}
