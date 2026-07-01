import { randomUUID } from 'crypto'
import { BrowserWindow } from 'electron'
import {
  AppConfig,
  CreateTicketInput,
  JiraIssue,
  PIPELINE_STAGE_WEIGHTS,
  PipelineProgress,
  PipelineRunResult,
  PipelineStage,
  PipelineStageLog,
  issuePassesFilters
} from '@shared/types'
import { JiraService } from './jira.service'
import { GitService } from './git.service'
import { AgentService } from './agent.service'
import { ReviewService } from './review.service'
import { CICDService } from './cicd.service'
import { NotificationService } from './notification.service'
import { PullRequestService } from './pr.service'
import { requestApproval } from './approval.service'
import { PreflightService, TicketIntelligenceService } from './health.service'
import { savePipelineRun, getPipelineHistory } from '@main/store/history.store'
import { pipelineLock } from './pipeline-lock.service'

export class OrchestratorService {
  private config: AppConfig
  private jira: JiraService
  private git: GitService
  private agent: AgentService
  private review: ReviewService
  private cicd: CICDService
  private notifications: NotificationService
  private pr: PullRequestService
  private preflight: PreflightService
  private intelligence: TicketIntelligenceService
  private running = false
  private stageHook: ((log: PipelineStageLog) => void) | null = null

  constructor(config: AppConfig) {
    this.config = config
    this.jira = new JiraService(config)
    this.git = new GitService(config)
    this.agent = new AgentService(config)
    this.review = new ReviewService()
    this.cicd = new CICDService(config, this.git)
    this.notifications = new NotificationService(config)
    this.pr = new PullRequestService(config)
    this.preflight = new PreflightService()
    this.intelligence = new TicketIntelligenceService()
  }

  enrichIssues(issues: JiraIssue[]): JiraIssue[] {
    const pastKeys = new Set(getPipelineHistory(100).map((h) => h.issueKey))
    const enriched = issues.map((issue) => {
      const { score, level, hints } = this.intelligence.scoreIssue(issue)
      return {
        ...issue,
        readinessScore: score,
        readinessLevel: level,
        readinessHints: hints,
        previouslyRun: pastKeys.has(issue.key)
      }
    })
    return this.config.smartTicketSort
      ? this.intelligence.sortByReadiness(enriched)
      : enriched
  }

  private emit(stage: PipelineStage, message: string, success: boolean): PipelineStageLog {
    const log: PipelineStageLog = {
      stage,
      message,
      timestamp: new Date().toISOString(),
      success
    }
    const progress: PipelineProgress = {
      stage,
      percent: PIPELINE_STAGE_WEIGHTS[stage] ?? 0,
      label: message
    }
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send('pipeline:progress', log)
      win.webContents.send('pipeline:progress-bar', progress)
    }
    this.stageHook?.(log)
    return log
  }

  async runPipelineForIssue(
    issue: JiraIssue,
    options?: {
      onStage?: (log: PipelineStageLog) => void
      headless?: boolean
      lockSource?: string
    }
  ): Promise<PipelineRunResult> {
    const lockSource = options?.lockSource ?? 'orchestrator'
    const release = pipelineLock.tryAcquire(lockSource)
    if (!release) {
      throw new Error(`Pipeline busy (${pipelineLock.getHolder()})`)
    }

    if (!issuePassesFilters(issue, this.config)) {
      release()
      throw new Error(`Issue ${issue.key} filtered out by advanced rules`)
    }

    this.running = true
    this.stageHook = options?.onStage ?? null
    const startedAt = new Date().toISOString()
    const startMs = Date.now()
    const stages: PipelineStageLog[] = []
    const branchName = this.git.branchNameForIssue(issue.key, issue.summary)
    const dryRun = this.config.dryRunMode
    let stashed = false

    try {
      stages.push(this.emit('preflight', 'Running pre-flight checks…', true))
      const preflight = await this.preflight.run(this.config, issue.key, issue.summary)
      for (const w of preflight.warnings) {
        stages.push(this.emit('preflight', `Warning: ${w}`, true))
      }
      if (!preflight.ok) {
        throw new Error(`Pre-flight failed: ${preflight.blockers.join('; ')}`)
      }

      stages.push(this.emit('detecting', `Processing ${issue.key}: ${issue.summary}${dryRun ? ' [DRY RUN]' : ''}`, true))
      if (!dryRun) await this.jira.transitionToInProgress(issue.key)

      const enrichedDescription = await this.jira.enrichWithComments(issue)

      stages.push(this.emit('generating', 'Creating feature branch and generating code…', true))
      stashed = await this.git.stashDirtyWork()
      if (stashed) stages.push(this.emit('generating', 'Stashed dirty working tree', true))
      await this.git.fetch()
      await this.git.checkoutBranch(branchName)

      const genResult = await this.agent.generateCodeForTicket(
        issue.key,
        issue.summary,
        enrichedDescription,
        (text) => this.emit('generating', text.slice(0, 200), true)
      )
      if (genResult.status === 'error') {
        throw new Error(`Code generation failed: ${genResult.result ?? 'unknown error'}`)
      }

      let review = await this.runReviewLoop(issue, stages)
      const diffPreview = await this.git.getDiffPreview()

      if (this.config.requireApprovalBeforePush && !dryRun) {
        stages.push(this.emit('awaiting-approval', 'Waiting for manual approval…', true))
        const approved = await requestApproval(
          {
            issueKey: issue.key,
            summary: issue.summary,
            branchName,
            diffPreview,
            reviewSummary: review.summary
          },
          options?.headless
            ? {
                headless: true,
                timeoutMinutes: this.config.approvalHeadlessTimeoutMinutes,
                autoApproveOnTimeout: false
              }
            : undefined
        )
        if (!approved) {
          throw new Error('Pipeline rejected by user at approval gate')
        }
      }

      let commitHash: string | undefined
      let pullRequestUrl: string | undefined

      if (dryRun) {
        stages.push(this.emit('committing', 'Dry run — skipping commit/push', true))
      } else {
        stages.push(this.emit('committing', 'Committing changes…', true))
        commitHash = await this.git.commitAll(
          `${issue.key}: ${issue.summary}\n\nImplemented by DevFlow Agent`
        )

        stages.push(this.emit('pushing', `Pushing branch ${branchName}…`, true))
        await this.git.push(branchName)

        if (this.config.autoCreatePullRequest) {
          stages.push(this.emit('creating-pr', 'Creating pull/merge request…', true))
          const remote = await this.git.getRemoteInfo()
          if (remote) {
            try {
              pullRequestUrl = await this.pr.createPullRequest(
                remote,
                branchName,
                issue.key,
                issue.summary,
                issue.description
              )
              stages.push(this.emit('creating-pr', `PR created: ${pullRequestUrl}`, true))
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err)
              stages.push(this.emit('creating-pr', `PR creation failed: ${msg}`, false))
            }
          }
        }

        stages.push(this.emit('updating-jira', 'Updating Jira ticket…', true))
        const comment = this.review.formatReviewComment(review, branchName, commitHash)
        const fullComment = pullRequestUrl ? `${comment}\n\nPR: ${pullRequestUrl}` : comment
        await this.jira.addComment(issue.key, fullComment)
        if (review.approved) await this.jira.transitionToDone(issue.key)
      }

      stages.push(this.emit('completed', `Pipeline completed for ${issue.key}`, true))

      const result: PipelineRunResult = {
        id: randomUUID(),
        issueKey: issue.key,
        branchName,
        commitHash,
        pullRequestUrl,
        review,
        stages,
        success: true,
        dryRun,
        durationMs: Date.now() - startMs,
        diffPreview
      }

      savePipelineRun(result, startedAt)
      await this.notifications.notifyPipelineResult(result)
      return result
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      stages.push(this.emit('failed', message, false))

      if (this.config.rollbackOnFailure && !dryRun) {
        stages.push(this.emit('failed', `Rolling back branch ${branchName}…`, false))
        await this.git.rollbackToBase(branchName)
      }

      const result: PipelineRunResult = {
        id: randomUUID(),
        issueKey: issue.key,
        branchName,
        review: { approved: false, summary: message, findings: [], rawOutput: '' },
        stages,
        success: false,
        error: message,
        dryRun,
        durationMs: Date.now() - startMs
      }
      savePipelineRun(result, startedAt)
      await this.notifications.notifyPipelineResult(result)
      return result
    } finally {
      if (stashed) {
        try {
          const restored = await this.git.popStash()
          if (restored) stages.push(this.emit('completed', 'Restored stashed working tree changes', true))
        } catch {
          // best-effort stash restore
        }
      }
      this.running = false
      this.stageHook = null
      release()
    }
  }

  private async runReviewLoop(issue: JiraIssue, stages: PipelineStageLog[]) {
    let review = this.review.parseReviewOutput('')
    let attempts = 0
    const maxAttempts = Math.max(1, this.config.maxReviewRetries + 1)

    while (attempts < maxAttempts) {
      attempts++
      stages.push(
        this.emit('reviewing', `AI review pass ${attempts}/${maxAttempts}…`, true)
      )
      const reviewRun = await this.agent.reviewChanges(
        issue.key,
        issue.summary,
        (text) => this.emit('reviewing', text.slice(0, 200), true)
      )
      review = this.review.parseReviewOutput(reviewRun.result ?? '')

      if (review.approved || attempts >= maxAttempts) break

      stages.push(
        this.emit('reviewing', 'Review requested changes — auto-fixing…', false)
      )
      const fixRun = await this.agent.generateCodeForTicket(
        issue.key,
        `${issue.summary} (address review findings, attempt ${attempts})`,
        review.rawOutput,
        (text) => this.emit('reviewing', text.slice(0, 200), true)
      )
      if (fixRun.status === 'error') break
    }

    return review
  }

  async detectAndRunNext(): Promise<PipelineRunResult | null> {
    const issues = this.enrichIssues(await this.jira.fetchPendingIssues(10))
    const filtered = issues.filter((i) => issuePassesFilters(i, this.config))
    if (filtered.length === 0) return null
    return this.runPipelineForIssue(filtered[0])
  }

  async runPipelineForKey(issueKey: string): Promise<PipelineRunResult> {
    const issue = await this.jira.getIssue(issueKey)
    return this.runPipelineForIssue(issue)
  }

  async createTicketFromSpec(spec: string): Promise<JiraIssue> {
    const draft = await this.agent.createTicketFromSpec(spec)
    const text = draft.result ?? ''

    const summary = text.match(/SUMMARY:\s*(.+)/i)?.[1]?.trim() ?? 'DevFlow generated task'
    const description =
      text.match(/DESCRIPTION:\s*([\s\S]*?)(?=TYPE:|PRIORITY:|LABELS:|$)/i)?.[1]?.trim() ?? spec
    const issueType = text.match(/TYPE:\s*(\w+)/i)?.[1]?.trim() ?? 'Task'
    const priority = text.match(/PRIORITY:\s*(\w+)/i)?.[1]?.trim()
    const labelsRaw = text.match(/LABELS:\s*(.+)/i)?.[1]?.trim()
    const labels = labelsRaw ? labelsRaw.split(',').map((l) => l.trim()) : ['devflow-agent']

    return this.jira.createTicket({ summary, description, issueType, priority, labels })
  }

  getCICDService(): CICDService {
    return this.cicd
  }

  getJiraService(): JiraService {
    return this.jira
  }

  getGitService(): GitService {
    return this.git
  }

  isRunning(): boolean {
    return this.running || pipelineLock.isLocked()
  }
}
