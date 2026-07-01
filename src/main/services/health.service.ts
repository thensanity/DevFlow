import { existsSync } from 'fs'
import { AppConfig, HealthReport, HealthStatus, PRIORITY_ORDER, JiraIssue } from '@shared/types'
import { JiraService } from './jira.service'
import { GitService } from './git.service'
import { CICDService } from './cicd.service'
import { BackendClient } from './backend-client.service'

function status(ok: boolean, message: string, detail?: string): HealthStatus {
  return { ok, message, detail, checkedAt: new Date().toISOString() }
}

export class HealthService {
  async runFullCheck(config: AppConfig): Promise<HealthReport> {
    const checks: HealthReport['checks'] = {
      config: this.checkConfig(config),
      jira: status(false, 'Not checked'),
      git: status(false, 'Not checked'),
      cursor: status(false, 'Not checked'),
      provider: status(false, 'Not checked')
    }

    if (!checks.config.ok) {
      return { ready: false, score: 0, checks }
    }

    checks.jira = await this.checkJira(config)
    checks.git = await this.checkGit(config)
    checks.cursor = await this.checkCursor(config)
    checks.provider = await this.checkProvider(config)
    if (config.backendEnabled) {
      checks.backend = await this.checkBackend(config)
    }

    const results = Object.values(checks)
    const passed = results.filter((c) => c.ok).length
    const score = Math.round((passed / results.length) * 100)
    const ready =
      checks.config.ok && checks.jira.ok && checks.git.ok && checks.cursor.ok &&
      (!checks.backend || checks.backend.ok)

    return { ready, score, checks }
  }

  private checkConfig(config: AppConfig): HealthStatus {
    const missing: string[] = []
    if (!config.cursorApiKey) missing.push('Cursor API Key')
    if (!config.jiraBaseUrl) missing.push('Jira URL')
    if (!config.jiraEmail) missing.push('Jira Email')
    if (!config.jiraApiToken) missing.push('Jira Token')
    if (!config.repoPath) missing.push('Repo Path')
    if (missing.length) {
      return status(false, `${missing.length} required fields missing`, missing.join(', '))
    }
    if (!existsSync(config.repoPath)) {
      return status(false, 'Repository path does not exist', config.repoPath)
    }
    return status(true, 'Configuration complete')
  }

  private async checkJira(config: AppConfig): Promise<HealthStatus> {
    try {
      const jira = new JiraService(config)
      await jira.testConnection()
      const count = (await jira.fetchPendingIssues(1)).length
      return status(true, 'Jira connected', count > 0 ? 'Pending tickets found' : 'No pending tickets')
    } catch (err) {
      return status(false, 'Jira connection failed', friendlyError(err))
    }
  }

  private async checkGit(config: AppConfig): Promise<HealthStatus> {
    try {
      const git = new GitService(config)
      const s = await git.getStatus()
      const warnings: string[] = []
      if (!s.isClean) warnings.push('working tree dirty')
      if (s.behind > 0) warnings.push(`${s.behind} commits behind remote`)
      return status(
        true,
        `Git OK on ${s.branch}`,
        warnings.length ? warnings.join('; ') : `${s.provider} · ${s.owner}/${s.repo}`
      )
    } catch (err) {
      return status(false, 'Git check failed', friendlyError(err))
    }
  }

  private async checkCursor(config: AppConfig): Promise<HealthStatus> {
    try {
      const { Cursor } = await import('@cursor/sdk')
      await Cursor.models.list({ apiKey: config.cursorApiKey })
      return status(true, 'Cursor API key valid')
    } catch (err) {
      return status(false, 'Cursor API invalid', friendlyError(err))
    }
  }

  private async checkProvider(config: AppConfig): Promise<HealthStatus> {
    try {
      const git = new GitService(config)
      const cicd = new CICDService(config, git)
      const result = await cicd.testProviderConnection()
      return status(result.ok, result.ok ? 'Git provider OK' : 'Provider check failed', result.message)
    } catch (err) {
      return status(false, 'Provider unreachable', friendlyError(err))
    }
  }

  private async checkBackend(config: AppConfig): Promise<HealthStatus> {
    try {
      const client = new BackendClient(config)
      if (!client.isConfigured()) {
        return status(false, 'Backend not configured', 'Set URL and API key')
      }
      const conn = await client.testConnection()
      if (!conn.connected) {
        return status(false, 'Backend unreachable', conn.error)
      }
      const detail = `${conn.stats?.jobsPending ?? 0} pending · ${conn.stats?.workersOnline ?? 0} workers`
      return status(true, 'Cloud backend connected', detail)
    } catch (err) {
      return status(false, 'Backend check failed', friendlyError(err))
    }
  }
}

function friendlyError(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export class PreflightService {
  async run(
    config: AppConfig,
    issueKey: string,
    summary: string
  ): Promise<{ ok: boolean; blockers: string[]; warnings: string[] }> {
    const blockers: string[] = []
    const warnings: string[] = []

    if (!config.preflightChecksEnabled) {
      return { ok: true, blockers, warnings }
    }

    const health = await new HealthService().runFullCheck(config)
    if (!health.checks.jira.ok) blockers.push(`Jira: ${health.checks.jira.message}`)
    if (!health.checks.git.ok) blockers.push(`Git: ${health.checks.git.message}`)
    if (!health.checks.cursor.ok) blockers.push(`Cursor: ${health.checks.cursor.message}`)

    try {
      const git = new GitService(config)
      const status = await git.getStatus()
      if (!status.isClean && !config.dryRunMode) {
        warnings.push('Working tree has uncommitted changes — pipeline will include them')
      }
      const branchName = git.branchNameForIssue(issueKey, summary)
      if (await git.branchExists(branchName)) {
        warnings.push(`Branch ${branchName} already exists — will checkout existing`)
      }
    } catch (err) {
      blockers.push(friendlyError(err))
    }

    return { ok: blockers.length === 0, blockers, warnings }
  }
}

export class TicketIntelligenceService {
  scoreIssue(issue: JiraIssue): {
    score: number
    level: 'ready' | 'partial' | 'needs-info'
    hints: string[]
  } {
    let score = 50
    const hints: string[] = []

    const priIdx = PRIORITY_ORDER.findIndex((p) => p.toLowerCase() === issue.priority.toLowerCase())
    if (priIdx >= 0) score += (PRIORITY_ORDER.length - priIdx) * 5

    if (issue.description.length > 100) score += 20
    else if (issue.description.length > 20) score += 10
    else hints.push('Add a detailed description')

    if (/acceptance criteria|given|when|then|requirements/i.test(issue.description)) score += 15
    else hints.push('Include acceptance criteria')

    if (issue.labels.includes('devflow-agent')) score += 5
    if (issue.assignee) score += 5

    score = Math.min(100, Math.max(0, score))
    const level = score >= 75 ? 'ready' : score >= 50 ? 'partial' : 'needs-info'
    return { score, level, hints }
  }

  sortByReadiness(issues: JiraIssue[]): JiraIssue[] {
    return [...issues].sort((a, b) => (b.readinessScore ?? 0) - (a.readinessScore ?? 0))
  }
}
