import { useEffect, useState } from 'react'
import { CICDWorkflowInfo, GitStatus, JiraIssue, PipelineProgress, PipelineStageLog } from '../../../shared/types'
import HealthPanel from './HealthPanel'
import PipelineProgressBar from './PipelineProgressBar'
import BackendPanel from './BackendPanel'

interface Props {
  issues: JiraIssue[]
  gitStatus: GitStatus | null
  logs: PipelineStageLog[]
  loading: boolean
  configValid: boolean
  onRefresh: () => void
  onRun: (key: string) => void
  onRunNext: () => void
  onRunBatch: () => void
}

function readinessBadge(issue: JiraIssue): JSX.Element | null {
  if (!issue.readinessLevel) return null
  const map = {
    ready: 'badge-success',
    partial: 'badge-warning',
    'needs-info': 'badge-error'
  } as const
  return (
    <span className={`badge ${map[issue.readinessLevel]}`} title={issue.readinessHints?.join(', ')}>
      {issue.readinessScore}% ready
    </span>
  )
}

export default function Dashboard({
  issues,
  gitStatus,
  logs,
  loading,
  configValid,
  onRefresh,
  onRun,
  onRunNext,
  onRunBatch
}: Props): JSX.Element {
  const [cicdInfo, setCicdInfo] = useState<CICDWorkflowInfo | null>(null)
  const [cicdMessage, setCicdMessage] = useState<string | null>(null)
  const [trayPolling, setTrayPolling] = useState(false)
  const [progress, setProgress] = useState<PipelineProgress | null>(null)

  useEffect(() => {
    if (configValid) {
      window.devflow.cicd.info().then(setCicdInfo).catch(() => setCicdInfo(null))
      window.devflow.tray.status().then((s) => setTrayPolling(s.polling))
    }
  }, [configValid, gitStatus])

  useEffect(() => {
    const unsub = window.devflow.pipeline.onProgressBar(setProgress)
    return unsub
  }, [])

  useEffect(() => {
    if (!loading && progress?.stage === 'completed') {
      const t = setTimeout(() => setProgress(null), 4000)
      return () => clearTimeout(t)
    }
  }, [loading, progress])

  const handleCICDInstall = async (): Promise<void> => {
    setCicdMessage(null)
    const info = await window.devflow.cicd.install()
    setCicdInfo(info)
    setCicdMessage(`Installed ${info.provider} workflow at ${info.path}`)
    await onRefresh()
  }

  const handleCICDDeploy = async (): Promise<void> => {
    setCicdMessage(null)
    const result = await window.devflow.cicd.deploy()
    setCicdInfo(result)
    const parts = [`Deployed ${result.provider} workflow`, `Commit: ${result.commitHash ?? 'n/a'}`]
    if (result.secretWired) {
      parts.push(result.secretWired.success ? result.secretWired.message : `Secret: ${result.secretWired.message}`)
    }
    setCicdMessage(parts.join(' · '))
    await onRefresh()
  }

  const handleWireSecrets = async (): Promise<void> => {
    setCicdMessage(null)
    const result = await window.devflow.cicd.wireSecrets()
    if (!result) {
      setCicdMessage('Secret wiring disabled in Settings')
      return
    }
    setCicdMessage(result.success ? result.message : `Failed: ${result.message}`)
  }

  const providerLabel = gitStatus?.provider ?? 'unknown'
  const topIssue = issues[0]

  return (
    <div>
      <HealthPanel />
      <BackendPanel />
      <PipelineProgressBar progress={loading ? progress : null} />

      {topIssue && configValid && (
        <div className="card smart-pick" style={{ marginTop: '1.25rem' }}>
          <span className="badge badge-info">Smart Pick</span>
          <strong style={{ marginLeft: '0.5rem' }}>{topIssue.key}</strong>
          <span style={{ marginLeft: '0.5rem', color: 'var(--text-muted)' }}>{topIssue.summary}</span>
          {readinessBadge(topIssue)}
          <button
            className="btn-primary"
            style={{ marginLeft: 'auto' }}
            disabled={loading}
            onClick={() => onRun(topIssue.key)}
          >
            Run Best Ticket
          </button>
        </div>
      )}

      <div className="grid-2" style={{ marginTop: '1.25rem' }}>
        <div>
          <div className="card" style={{ marginBottom: '1.25rem' }}>
            <div className="section-title">Repository</div>
            {gitStatus ? (
              <>
                <div className="stat-row">
                  <div className="stat">
                    <strong>Provider:</strong>{' '}
                    <span className="badge badge-info">{providerLabel}</span>
                  </div>
                  <div className="stat">
                    <strong>Branch:</strong> {gitStatus.branch}
                  </div>
                  <div className="stat">
                    <strong>Clean:</strong>{' '}
                    {gitStatus.isClean ? (
                      <span className="badge badge-success">Yes</span>
                    ) : (
                      <span className="badge badge-warning">No</span>
                    )}
                  </div>
                </div>
                {gitStatus.owner && gitStatus.repo && (
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
                    {gitStatus.owner}/{gitStatus.repo}
                  </p>
                )}
              </>
            ) : (
              <p className="empty">Connect a repository in Settings</p>
            )}
          </div>

          {trayPolling && (
            <div className="card tray-banner" style={{ marginBottom: '1.25rem' }}>
              <span className="pulse" />
              Background polling active
            </div>
          )}

          <div className="card">
            <div className="section-title">Jira Tickets</div>
            <div className="actions">
              <button className="btn-secondary" onClick={onRefresh} disabled={loading}>Refresh</button>
              <button className="btn-primary" onClick={onRunNext} disabled={loading || !configValid || issues.length === 0}>
                {loading ? 'Running…' : 'Run Next'}
              </button>
              <button className="btn-secondary" onClick={onRunBatch} disabled={loading || !configValid || issues.length === 0}>
                Run All
              </button>
            </div>

            {issues.length === 0 ? (
              <p className="empty">No matching tickets. Tag with <code>devflow-agent</code> or adjust JQL.</p>
            ) : (
              <div className="issue-list">
                {issues.map((issue) => (
                  <div key={issue.key} className="issue-item">
                    <div style={{ flex: 1 }}>
                      <div className="issue-meta">
                        {issue.key} · {issue.status} · {issue.priority}
                        {issue.previouslyRun && <span className="badge badge-info" style={{ marginLeft: '0.35rem' }}>rerun</span>}
                      </div>
                      <div className="issue-summary">{issue.summary}</div>
                      <div style={{ marginTop: '0.35rem' }}>{readinessBadge(issue)}</div>
                    </div>
                    <button className="btn-primary" disabled={loading || !configValid} onClick={() => onRun(issue.key)}>
                      Run
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div>
          <div className="card" style={{ marginBottom: '1.25rem' }}>
            <div className="section-title">CI/CD — {cicdInfo?.provider ?? providerLabel}</div>
            <div className="actions">
              <button className="btn-secondary" onClick={handleCICDInstall} disabled={!configValid}>Install</button>
              <button className="btn-primary" onClick={handleCICDDeploy} disabled={!configValid}>Deploy + Push</button>
              <button className="btn-secondary" onClick={handleWireSecrets} disabled={!configValid}>Wire Secret</button>
            </div>
            {cicdMessage && <p style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{cicdMessage}</p>}
          </div>

          <div className="card">
            <div className="section-title">Pipeline Log</div>
            {logs.length === 0 ? (
              <p className="empty">Pipeline activity will appear here</p>
            ) : (
              <div className="log-list">
                {logs.map((log, i) => (
                  <div key={`${log.timestamp}-${i}`} className={`log-entry ${log.success ? 'success' : 'fail'}`}>
                    <span className="log-time">{new Date(log.timestamp).toLocaleTimeString()}</span>
                    <span className="badge badge-info">{log.stage}</span> {log.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
