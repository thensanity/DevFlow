import { AppConfig } from '@shared/types'
import { getConfig } from '@main/store/config.store'
import { BackendClient } from './backend-client.service'
import { OrchestratorService } from './orchestrator.service'
import { pipelineLock } from './pipeline-lock.service'

export class BackendWorkerService {
  private timer: ReturnType<typeof setInterval> | null = null
  private busy = false
  private client: BackendClient | null = null
  private workerRegistered = false

  start(): void {
    this.stop()
    const config = getConfig()
    if (!config.backendEnabled || !config.backendWorkerEnabled) return
    if (!config.backendUrl || !config.backendApiKey) return

    this.client = new BackendClient(config, 'worker')
    void this.client.registerWorker().then(() => {
      this.workerRegistered = true
    })

    const pollMs = Math.max(config.backendWorkerPollSeconds, 5) * 1000
    this.timer = setInterval(() => void this.poll(), pollMs)
    void this.poll()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.workerRegistered = false
  }

  restart(): void {
    this.stop()
    this.start()
  }

  isWorkerRegistered(): boolean {
    return this.workerRegistered
  }

  private async poll(): Promise<void> {
    if (this.busy || !this.client) return
    if (pipelineLock.isLocked()) return

    const config = getConfig()
    if (!config.backendWorkerEnabled) return

    try {
      await this.client.heartbeat(false)
      const job = await this.client.pollNextJob()
      if (!job) return

      const release = pipelineLock.tryAcquire('cloud-worker')
      if (!release) {
        await this.client.completeJob(job.id, {
          success: false,
          error: 'Local pipeline busy — try again later'
        })
        return
      }

      this.busy = true
      await this.client.heartbeat(true)

      const orchestrator = new OrchestratorService(config)
      const issue = await orchestrator.getJiraService().getIssue(job.issueKey)

      try {
        const result = await orchestrator.runPipelineForIssue(issue, {
          headless: true,
          lockSource: 'cloud-worker',
          onStage: (log) => {
            void this.client?.reportProgress(job.id, log.stage, log.message, log.success)
          }
        })
        await this.client.completeJob(job.id, {
          success: result.success,
          branchName: result.branchName,
          commitHash: result.commitHash,
          pullRequestUrl: result.pullRequestUrl,
          error: result.error,
          durationMs: result.durationMs,
          dryRun: result.dryRun
        })
      } catch (err) {
        await this.client.completeJob(job.id, {
          success: false,
          error: err instanceof Error ? err.message : String(err)
        })
      } finally {
        release()
      }
    } catch {
      // connection error — retry next poll
    } finally {
      this.busy = false
      await this.client?.heartbeat(false)
    }
  }

  isBusy(): boolean {
    return this.busy
  }
}
