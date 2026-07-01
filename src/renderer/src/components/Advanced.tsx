import { useEffect, useState } from 'react'
import {
  AppConfig,
  DEFAULT_BRANCH_TEMPLATE,
  PipelineAnalytics,
  PipelineHistoryEntry,
  QueueStatus,
  SchedulerStatus,
  WebhookStatus
} from '../../../shared/types'
import HistoryDetailModal from './HistoryDetailModal'

interface Props {
  config: AppConfig
  onSave: (partial: Partial<AppConfig>) => Promise<void>
}

function formatDuration(ms: number): string {
  if (ms < 60000) return `${Math.round(ms / 1000)}s`
  return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`
}

export default function Advanced({ config, onSave }: Props): JSX.Element {
  const [form, setForm] = useState<AppConfig>(config)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [history, setHistory] = useState<PipelineHistoryEntry[]>([])
  const [analytics, setAnalytics] = useState<PipelineAnalytics | null>(null)
  const [webhook, setWebhook] = useState<WebhookStatus | null>(null)
  const [scheduler, setScheduler] = useState<SchedulerStatus | null>(null)
  const [queue, setQueue] = useState<QueueStatus | null>(null)
  const [selectedHistory, setSelectedHistory] = useState<PipelineHistoryEntry | null>(null)

  const update = <K extends keyof AppConfig>(key: K, value: AppConfig[K]): void => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const refresh = async (): Promise<void> => {
    const [h, a, w, s, q] = await Promise.all([
      window.devflow.history.list(30),
      window.devflow.analytics.get(),
      window.devflow.webhook.status(),
      window.devflow.scheduler.status(),
      window.devflow.queue.status()
    ])
    setHistory(h)
    setAnalytics(a)
    setWebhook(w)
    setScheduler(s)
    setQueue(q)
  }

  useEffect(() => {
    refresh()
    const interval = setInterval(refresh, 10000)
    return () => clearInterval(interval)
  }, [])

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      await onSave(form)
      setMessage('Advanced settings saved.')
      await refresh()
    } finally {
      setSaving(false)
    }
  }

  const exportConfig = async (): Promise<void> => {
    const path = await window.devflow.config.export()
    setMessage(path ? `Exported to ${path}` : 'Export cancelled')
  }

  const importConfig = async (): Promise<void> => {
    const result = await window.devflow.config.import()
    if (result) {
      setForm(result)
      setMessage('Config imported successfully.')
      await refresh()
    }
  }

  return (
    <div className="advanced-layout">
      {analytics && (
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-value">{analytics.totalRuns}</div>
            <div className="stat-label">Total Runs</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{analytics.successRate}%</div>
            <div className="stat-label">Success Rate</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{formatDuration(analytics.avgDurationMs)}</div>
            <div className="stat-label">Avg Duration</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{analytics.runsToday}</div>
            <div className="stat-label">Runs Today</div>
          </div>
        </div>
      )}

      <div className="grid-2">
        <div>
          <div className="card" style={{ marginBottom: '1.25rem' }}>
            <div className="section-title">Agent & Pipeline</div>
            <div className="form-group">
              <label>Agent Model</label>
              <select value={form.agentModel} onChange={(e) => update('agentModel', e.target.value)}>
                <option value="composer-2.5">composer-2.5</option>
                <option value="auto">auto</option>
              </select>
            </div>
            <div className="form-group">
              <label>Branch Name Template</label>
              <input
                value={form.branchNameTemplate}
                onChange={(e) => update('branchNameTemplate', e.target.value)}
                placeholder={DEFAULT_BRANCH_TEMPLATE}
              />
              <small style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                Tokens: {'{key}'}, {'{slug}'}
              </small>
            </div>
            <div className="form-group">
              <label>Max Review Retries</label>
              <input
                type="number"
                min={0}
                max={5}
                value={form.maxReviewRetries}
                onChange={(e) => update('maxReviewRetries', Number(e.target.value))}
              />
            </div>
            <div className="form-group">
              <label>Custom Codegen Prompt (optional)</label>
              <textarea
                rows={4}
                value={form.customCodegenPrompt}
                onChange={(e) => update('customCodegenPrompt', e.target.value)}
                placeholder="Use {issueKey}, {summary}, {description}"
              />
            </div>
            <div className="form-group">
              <label>Custom Review Prompt (optional)</label>
              <textarea
                rows={4}
                value={form.customReviewPrompt}
                onChange={(e) => update('customReviewPrompt', e.target.value)}
                placeholder="Use {issueKey}, {summary}"
              />
            </div>
            <div className="form-group">
              <label>
                <input type="checkbox" checked={form.dryRunMode} onChange={(e) => update('dryRunMode', e.target.checked)} style={{ width: 'auto', marginRight: '0.5rem' }} />
                Dry run (generate + review only, no commit/push)
              </label>
            </div>
            <div className="form-group">
              <label>
                <input type="checkbox" checked={form.requireApprovalBeforePush} onChange={(e) => update('requireApprovalBeforePush', e.target.checked)} style={{ width: 'auto', marginRight: '0.5rem' }} />
                Require manual approval before push
              </label>
            </div>
            {form.requireApprovalBeforePush && (
              <div className="form-group">
                <label>Headless approval timeout (minutes, cloud worker)</label>
                <input
                  type="number"
                  min={1}
                  value={form.approvalHeadlessTimeoutMinutes}
                  onChange={(e) => update('approvalHeadlessTimeoutMinutes', Number(e.target.value))}
                />
                <small style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                  Cloud worker waits this long for UI approval, then rejects if no response.
                </small>
              </div>
            )}
            <div className="form-group">
              <label>
                <input type="checkbox" checked={form.autoCreatePullRequest} onChange={(e) => update('autoCreatePullRequest', e.target.checked)} style={{ width: 'auto', marginRight: '0.5rem' }} />
                Auto-create PR/MR after push
              </label>
            </div>
          </div>

          <div className="card" style={{ marginBottom: '1.25rem' }}>
            <div className="section-title">Issue Filters</div>
            <div className="form-group">
              <label>Exclude Issue Types (comma-separated)</label>
              <input
                value={form.excludeIssueTypes}
                onChange={(e) => update('excludeIssueTypes', e.target.value)}
                placeholder="Epic, Sub-task"
              />
            </div>
            <div className="form-group">
              <label>Minimum Priority</label>
              <select value={form.minPriority} onChange={(e) => update('minPriority', e.target.value)}>
                <option value="">Any</option>
                <option value="Highest">Highest</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>

          <div className="card" style={{ marginBottom: '1.25rem' }}>
            <div className="section-title">Robustness & Intelligence</div>
            <div className="form-group">
              <label>
                <input type="checkbox" checked={form.preflightChecksEnabled} onChange={(e) => update('preflightChecksEnabled', e.target.checked)} style={{ width: 'auto', marginRight: '0.5rem' }} />
                Pre-flight checks before every pipeline
              </label>
            </div>
            <div className="form-group">
              <label>
                <input type="checkbox" checked={form.rollbackOnFailure} onChange={(e) => update('rollbackOnFailure', e.target.checked)} style={{ width: 'auto', marginRight: '0.5rem' }} />
                Rollback feature branch on failure
              </label>
            </div>
            <div className="form-group">
              <label>
                <input type="checkbox" checked={form.enrichFromJiraComments} onChange={(e) => update('enrichFromJiraComments', e.target.checked)} style={{ width: 'auto', marginRight: '0.5rem' }} />
                Enrich tickets with recent Jira comments
              </label>
            </div>
            <div className="form-group">
              <label>
                <input type="checkbox" checked={form.smartTicketSort} onChange={(e) => update('smartTicketSort', e.target.checked)} style={{ width: 'auto', marginRight: '0.5rem' }} />
                Smart sort tickets by readiness score
              </label>
            </div>
            <div className="form-group">
              <label>API Retry Attempts</label>
              <input type="number" min={1} max={5} value={form.apiRetryAttempts} onChange={(e) => update('apiRetryAttempts', Number(e.target.value))} />
            </div>
          </div>

          <div className="card">
            <div className="section-title">Batch Queue</div>
            <div className="form-group">
              <label>
                <input type="checkbox" checked={form.batchQueueEnabled} onChange={(e) => update('batchQueueEnabled', e.target.checked)} style={{ width: 'auto', marginRight: '0.5rem' }} />
                Enable batch queue for multiple tickets
              </label>
            </div>
            <div className="form-group">
              <label>Max Queue Size</label>
              <input type="number" min={1} max={50} value={form.maxQueueSize} onChange={(e) => update('maxQueueSize', Number(e.target.value))} />
            </div>
            {queue && (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Queue: {queue.length} waiting · {queue.processing ? 'processing' : 'idle'}
                {queue.length > 0 && (
                  <button className="btn-secondary" style={{ marginLeft: '0.5rem', padding: '0.2rem 0.5rem' }} onClick={() => void window.devflow.queue.clear().then(refresh)}>
                    Clear
                  </button>
                )}
              </p>
            )}
          </div>
        </div>

        <div>
          <div className="card" style={{ marginBottom: '1.25rem' }}>
            <div className="section-title">Jira Webhook Server</div>
            <div className="form-group">
              <label>
                <input type="checkbox" checked={form.webhookEnabled} onChange={(e) => update('webhookEnabled', e.target.checked)} style={{ width: 'auto', marginRight: '0.5rem' }} />
                Enable local webhook listener
              </label>
            </div>
            <div className="form-group">
              <label>Port</label>
              <input type="number" value={form.webhookPort} onChange={(e) => update('webhookPort', Number(e.target.value))} />
            </div>
            <div className="form-group">
              <label>Webhook Secret (optional)</label>
              <input type="password" value={form.webhookSecret} onChange={(e) => update('webhookSecret', e.target.value)} />
            </div>
            {webhook && (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                <p>URL: <code>{webhook.url}</code></p>
                <p>Status: {webhook.running ? <span className="badge badge-success">Running</span> : <span className="badge badge-warning">Stopped</span>}</p>
                <p>Received: {webhook.receivedCount} events</p>
              </div>
            )}
          </div>

          <div className="card" style={{ marginBottom: '1.25rem' }}>
            <div className="section-title">Cron Scheduler</div>
            <div className="form-group">
              <label>
                <input type="checkbox" checked={form.cronEnabled} onChange={(e) => update('cronEnabled', e.target.checked)} style={{ width: 'auto', marginRight: '0.5rem' }} />
                Enable cron-based pipeline runs
              </label>
            </div>
            <div className="form-group">
              <label>Cron Expression</label>
              <input value={form.cronExpression} onChange={(e) => update('cronExpression', e.target.value)} placeholder="0 9,17 * * 1-5" />
              <small style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>Example: 9am & 5pm weekdays</small>
            </div>
            {scheduler && scheduler.enabled && (
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                Next run: {scheduler.nextRunAt ? new Date(scheduler.nextRunAt).toLocaleString() : '—'}
              </p>
            )}
          </div>

          <div className="card" style={{ marginBottom: '1.25rem' }}>
            <div className="section-title">Notifications</div>
            <div className="form-group">
              <label>Slack Webhook URL</label>
              <input value={form.slackWebhookUrl} onChange={(e) => update('slackWebhookUrl', e.target.value)} placeholder="https://hooks.slack.com/..." />
            </div>
            <div className="form-group">
              <label>Discord Webhook URL</label>
              <input value={form.discordWebhookUrl} onChange={(e) => update('discordWebhookUrl', e.target.value)} placeholder="https://discord.com/api/webhooks/..." />
            </div>
            <div className="form-group">
              <label>
                <input type="checkbox" checked={form.notifyOnSuccess} onChange={(e) => update('notifyOnSuccess', e.target.checked)} style={{ width: 'auto', marginRight: '0.5rem' }} />
                Notify on success
              </label>
            </div>
            <div className="form-group">
              <label>
                <input type="checkbox" checked={form.notifyOnFailure} onChange={(e) => update('notifyOnFailure', e.target.checked)} style={{ width: 'auto', marginRight: '0.5rem' }} />
                Notify on failure
              </label>
            </div>
          </div>

          <div className="card">
            <div className="section-title">Config Backup</div>
            <div className="actions">
              <button className="btn-secondary" onClick={() => void exportConfig()}>Export Config</button>
              <button className="btn-secondary" onClick={() => void importConfig()}>Import Config</button>
            </div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1.25rem' }}>
        <div className="section-title">Pipeline History</div>
        <div className="actions">
          <button className="btn-secondary" onClick={() => void refresh()}>Refresh</button>
          <button className="btn-danger" onClick={() => void window.devflow.history.clear().then(refresh)}>Clear History</button>
        </div>
        {history.length === 0 ? (
          <p className="empty">No pipeline runs recorded yet</p>
        ) : (
          <div className="history-table-wrap">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Status</th>
                  <th>Branch</th>
                  <th>Duration</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedHistory(h)}>
                    <td>{h.issueKey}{h.dryRun ? ' (dry)' : ''}</td>
                    <td>{h.success ? <span className="badge badge-success">OK</span> : <span className="badge badge-error">Fail</span>}</td>
                    <td><code>{h.branchName}</code></td>
                    <td>{h.durationMs ? formatDuration(h.durationMs) : '—'}</td>
                    <td>{new Date(h.finishedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="actions" style={{ marginTop: '1.25rem' }}>
        <button className="btn-primary" onClick={() => void save()} disabled={saving}>Save Advanced Settings</button>
      </div>
      {message && <p style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{message}</p>}

      {selectedHistory && (
        <HistoryDetailModal entry={selectedHistory} onClose={() => setSelectedHistory(null)} />
      )}
    </div>
  )
}
