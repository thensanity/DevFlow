import { randomUUID } from 'crypto'
import { AppConfig, JiraIssue } from '@shared/types'

interface QueueItem {
  id: string
  issue: JiraIssue
  enqueuedAt: string
}

type QueueProcessor = (issue: JiraIssue) => Promise<void>

export class PipelineQueueService {
  private queue: QueueItem[] = []
  private processing = false
  private processor: QueueProcessor | null = null

  setProcessor(processor: QueueProcessor): void {
    this.processor = processor
  }

  getStatus(config: AppConfig): {
    length: number
    processing: boolean
    items: Array<{ issueKey: string; summary: string; enqueuedAt: string }>
  } {
    return {
      length: this.queue.length,
      processing: this.processing,
      items: this.queue.map((q) => ({
        issueKey: q.issue.key,
        summary: q.issue.summary,
        enqueuedAt: q.enqueuedAt
      }))
    }
  }

  enqueue(issue: JiraIssue, config: AppConfig): boolean {
    if (this.queue.some((q) => q.issue.key === issue.key)) return false
    if (this.queue.length >= config.maxQueueSize) return false
    this.queue.push({ id: randomUUID(), issue, enqueuedAt: new Date().toISOString() })
    void this.processNext()
    return true
  }

  enqueueMany(issues: JiraIssue[], config: AppConfig): number {
    let added = 0
    for (const issue of issues) {
      if (this.enqueue(issue, config)) added++
    }
    return added
  }

  clear(): void {
    this.queue = []
  }

  private async processNext(): Promise<void> {
    if (this.processing || !this.processor || this.queue.length === 0) return
    this.processing = true
    const item = this.queue.shift()!
    try {
      await this.processor(item.issue)
    } finally {
      this.processing = false
      if (this.queue.length > 0) void this.processNext()
    }
  }
}
