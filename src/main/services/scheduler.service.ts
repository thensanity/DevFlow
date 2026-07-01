import { Cron } from 'croner'
import { AppConfig } from '@shared/types'

type CronHandler = () => Promise<void>

export class SchedulerService {
  private job: Cron | null = null
  private lastRunAt: string | undefined
  private handler: CronHandler | null = null

  setHandler(handler: CronHandler): void {
    this.handler = handler
  }

  getStatus(config: AppConfig): {
    enabled: boolean
    expression: string
    nextRunAt?: string
    lastRunAt?: string
  } {
    const next = this.job?.nextRun()
    return {
      enabled: config.cronEnabled && this.job !== null,
      expression: config.cronExpression,
      nextRunAt: next ? next.toISOString() : undefined,
      lastRunAt: this.lastRunAt
    }
  }

  restart(config: AppConfig): void {
    this.stop()
    if (!config.cronEnabled || !config.cronExpression.trim()) return

    try {
      this.job = new Cron(config.cronExpression, { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }, () => {
        this.lastRunAt = new Date().toISOString()
        void this.handler?.()
      })
    } catch {
      this.job = null
    }
  }

  stop(): void {
    this.job?.stop()
    this.job = null
  }
}
