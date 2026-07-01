import { useEffect, useState } from 'react'
import { AppConfig, GitProvider, UpdateStatus } from '../../../shared/types'

interface Props {
  config: AppConfig
  onSave: (partial: Partial<AppConfig>) => Promise<void>
}

const PROVIDERS: { value: GitProvider; label: string }[] = [
  { value: 'auto', label: 'Auto-detect from remote URL' },
  { value: 'github', label: 'GitHub' },
  { value: 'gitlab', label: 'GitLab' },
  { value: 'bitbucket', label: 'Bitbucket' }
]

export default function Settings({ config, onSave }: Props): JSX.Element {
  const [form, setForm] = useState<AppConfig>(config)
  const [saving, setSaving] = useState(false)
  const [testResult, setTestResult] = useState<string | null>(null)
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null)

  useEffect(() => {
    void window.devflow.update.status().then(setUpdateStatus)
    return window.devflow.update.onStatus(setUpdateStatus)
  }, [])

  const update = <K extends keyof AppConfig>(key: K, value: AppConfig[K]): void => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const handleSave = async (): Promise<void> => {
    setSaving(true)
    try {
      await onSave(form)
      setTestResult('Settings saved.')
    } finally {
      setSaving(false)
    }
  }

  const testJira = async (): Promise<void> => {
    setSaving(true)
    setTestResult(null)
    try {
      await onSave(form)
      await window.devflow.jira.test()
      setTestResult('Jira connection successful.')
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const testProvider = async (): Promise<void> => {
    setSaving(true)
    setTestResult(null)
    try {
      await onSave(form)
      const result = await window.devflow.cicd.testProvider()
      setTestResult(result.message)
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const testAll = async (): Promise<void> => {
    setSaving(true)
    setTestResult(null)
    try {
      await onSave(form)
      const report = await window.devflow.health.check()
      const failed = Object.entries(report.checks)
        .filter(([, c]) => !c.ok)
        .map(([k, c]) => `${k}: ${c.message}`)
      setTestResult(
        report.ready
          ? `All systems ready (${report.score}%)`
          : `Score ${report.score}% — ${failed.join('; ')}`
      )
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const showGithub = form.gitProvider === 'github' || form.gitProvider === 'auto'
  const showGitlab = form.gitProvider === 'gitlab' || form.gitProvider === 'auto'
  const showBitbucket = form.gitProvider === 'bitbucket' || form.gitProvider === 'auto'

  return (
    <div style={{ maxWidth: 720 }}>
      <div className="card">
        <div className="section-title">Cursor AI</div>
        <div className="form-group">
          <label>Cursor API Key</label>
          <input
            type="password"
            value={form.cursorApiKey}
            onChange={(e) => update('cursorApiKey', e.target.value)}
            placeholder="cursor_..."
          />
        </div>
      </div>

      <div className="card" style={{ marginTop: '1.25rem' }}>
        <div className="section-title">Atlassian / Jira</div>
        <div className="form-group">
          <label>Jira Base URL</label>
          <input
            value={form.jiraBaseUrl}
            onChange={(e) => update('jiraBaseUrl', e.target.value)}
            placeholder="https://your-domain.atlassian.net"
          />
        </div>
        <div className="form-group">
          <label>Email</label>
          <input
            value={form.jiraEmail}
            onChange={(e) => update('jiraEmail', e.target.value)}
            placeholder="you@company.com"
          />
        </div>
        <div className="form-group">
          <label>API Token</label>
          <input
            type="password"
            value={form.jiraApiToken}
            onChange={(e) => update('jiraApiToken', e.target.value)}
          />
        </div>
        <div className="form-group">
          <label>Project Key</label>
          <input
            value={form.jiraProjectKey}
            onChange={(e) => update('jiraProjectKey', e.target.value)}
            placeholder="PROJ"
          />
        </div>
        <div className="form-group">
          <label>JQL (use {'{projectKey}'} placeholder)</label>
          <textarea
            rows={3}
            value={form.jiraJql}
            onChange={(e) => update('jiraJql', e.target.value)}
          />
        </div>
      </div>

      <div className="card" style={{ marginTop: '1.25rem' }}>
        <div className="section-title">Git Repository</div>
        <div className="form-group">
          <label>Local Repository Path</label>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              value={form.repoPath}
              onChange={(e) => update('repoPath', e.target.value)}
              placeholder="C:/path/to/your/repo"
            />
            <button
              type="button"
              className="btn-secondary"
              onClick={async () => {
                const path = await window.devflow.dialog.selectFolder()
                if (path) update('repoPath', path)
              }}
            >
              Browse
            </button>
          </div>
        </div>
        <div className="form-group">
          <label>Git Provider</label>
          <select
            value={form.gitProvider}
            onChange={(e) => update('gitProvider', e.target.value as GitProvider)}
          >
            {PROVIDERS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label>Remote Name</label>
          <input
            value={form.gitRemote}
            onChange={(e) => update('gitRemote', e.target.value)}
          />
        </div>
        <div className="form-group">
          <label>Default Branch</label>
          <input
            value={form.gitDefaultBranch}
            onChange={(e) => update('gitDefaultBranch', e.target.value)}
          />
        </div>
      </div>

      <div className="card" style={{ marginTop: '1.25rem' }}>
        <div className="section-title">CI/CD Provider Credentials</div>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
          Used to wire <code>CURSOR_API_KEY</code> into your repo&apos;s CI secrets/variables.
        </p>

        {showGithub && (
          <div className="form-group">
            <label>GitHub Personal Access Token</label>
            <input
              type="password"
              value={form.githubToken}
              onChange={(e) => update('githubToken', e.target.value)}
              placeholder="ghp_... (repo + workflow secrets scope)"
            />
          </div>
        )}

        {showGitlab && (
          <>
            <div className="form-group">
              <label>GitLab Base URL</label>
              <input
                value={form.gitlabBaseUrl}
                onChange={(e) => update('gitlabBaseUrl', e.target.value)}
                placeholder="https://gitlab.com"
              />
            </div>
            <div className="form-group">
              <label>GitLab Personal Access Token</label>
              <input
                type="password"
                value={form.gitlabToken}
                onChange={(e) => update('gitlabToken', e.target.value)}
                placeholder="glpat-... (api scope)"
              />
            </div>
          </>
        )}

        {showBitbucket && (
          <>
            <div className="form-group">
              <label>Bitbucket Username</label>
              <input
                value={form.bitbucketUsername}
                onChange={(e) => update('bitbucketUsername', e.target.value)}
              />
            </div>
            <div className="form-group">
              <label>Bitbucket App Password</label>
              <input
                type="password"
                value={form.bitbucketAppPassword}
                onChange={(e) => update('bitbucketAppPassword', e.target.value)}
                placeholder="Pipelines + repository write"
              />
            </div>
          </>
        )}

        <div className="form-group">
          <label>
            <input
              type="checkbox"
              checked={form.wireCiSecrets}
              onChange={(e) => update('wireCiSecrets', e.target.checked)}
              style={{ width: 'auto', marginRight: '0.5rem' }}
            />
            Auto-wire CURSOR_API_KEY when deploying CI/CD
          </label>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1.25rem' }}>
        <div className="section-title">Cloud Backend</div>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
          Deploy the server for public Jira webhooks. Your desktop app acts as a worker that executes
          pipelines locally.
        </p>
        <div className="form-group">
          <label>
            <input
              type="checkbox"
              checked={form.backendEnabled}
              onChange={(e) => update('backendEnabled', e.target.checked)}
              style={{ width: 'auto', marginRight: '0.5rem' }}
            />
            Connect to cloud backend
          </label>
        </div>
        <div className="form-group">
          <label>Backend URL</label>
          <input
            value={form.backendUrl}
            onChange={(e) => update('backendUrl', e.target.value)}
            placeholder="http://localhost:8787 or https://your-server.com"
          />
        </div>
        <div className="form-group">
          <label>Backend API Key</label>
          <input
            type="password"
            value={form.backendApiKey}
            onChange={(e) => update('backendApiKey', e.target.value)}
            placeholder="Matches API_KEY in server .env"
          />
        </div>
        <div className="form-group">
          <label>Tenant ID</label>
          <input
            value={form.backendTenantId}
            onChange={(e) => update('backendTenantId', e.target.value)}
            placeholder="default"
          />
        </div>
        <div className="form-group">
          <label>
            <input
              type="checkbox"
              checked={form.backendUseJwt}
              onChange={(e) => update('backendUseJwt', e.target.checked)}
              style={{ width: 'auto', marginRight: '0.5rem' }}
            />
            Use JWT auth (exchange API key for token)
          </label>
        </div>
        <div className="form-group">
          <label>
            <input
              type="checkbox"
              checked={form.backendWorkerEnabled}
              onChange={(e) => update('backendWorkerEnabled', e.target.checked)}
              style={{ width: 'auto', marginRight: '0.5rem' }}
            />
            Run as worker (poll backend and execute jobs on this machine)
          </label>
          {form.backendWorkerEnabled && (
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
              When worker mode is on, automatic local Jira polling and cron runs are paused to avoid duplicate pipelines.
            </p>
          )}
        </div>
        <div className="form-group">
          <label>Worker Poll Interval (seconds)</label>
          <input
            type="number"
            min={5}
            value={form.backendWorkerPollSeconds}
            onChange={(e) => update('backendWorkerPollSeconds', Number(e.target.value))}
          />
        </div>
        <div className="form-group">
          <label>Machine ID (optional)</label>
          <input
            value={form.backendMachineId}
            onChange={(e) => update('backendMachineId', e.target.value)}
            placeholder="Auto-generated from hostname if empty"
          />
        </div>
        <div className="form-group">
          <label>Worker tags (comma-separated)</label>
          <input
            value={form.backendWorkerTags}
            onChange={(e) => update('backendWorkerTags', e.target.value)}
            placeholder="frontend, gpu, team-a"
          />
        </div>
        <div className="form-group">
          <label>
            <input
              type="checkbox"
              checked={form.backendPreferLocalJobs}
              onChange={(e) => update('backendPreferLocalJobs', e.target.checked)}
              style={{ width: 'auto', marginRight: '0.5rem' }}
            />
            Prefer this machine when queueing jobs from the app
          </label>
        </div>
        <button
          type="button"
          className="btn-secondary"
          disabled={saving || !form.backendEnabled}
          onClick={async () => {
            setSaving(true)
            try {
              await onSave(form)
              const status = await window.devflow.backend.test()
              setTestResult(
                status.connected
                  ? `Backend connected · ${status.stats?.jobsPending ?? 0} jobs pending`
                  : `Backend failed: ${status.error}`
              )
            } finally {
              setSaving(false)
            }
          }}
        >
          Test Backend Connection
        </button>
        {form.backendEnabled && (
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.75rem' }}>
            Jira webhook URL:{' '}
            <code>
              {form.backendUrl.replace(/\/$/, '')}/webhooks/jira/{form.backendTenantId || 'default'}
            </code>
            <br />
            Header: <code>Authorization: Bearer WEBHOOK_SECRET</code>
            <br />
            Optional HMAC: <code>X-DevFlow-Signature: sha256=&lt;hex&gt;</code>
            <br />
            Tenant header: <code>X-DevFlow-Tenant: {form.backendTenantId || 'default'}</code>
          </p>
        )}
      </div>

      <div className="card" style={{ marginTop: '1.25rem' }}>
        <div className="section-title">Automation & System Tray</div>
        <div className="form-group">
          <label>
            <input
              type="checkbox"
              checked={form.autoRunPipeline}
              onChange={(e) => update('autoRunPipeline', e.target.checked)}
              style={{ width: 'auto', marginRight: '0.5rem' }}
            />
            Auto-run pipeline when tickets are detected
          </label>
        </div>
        <div className="form-group">
          <label>Poll Interval (minutes)</label>
          <input
            type="number"
            min={1}
            value={form.pollIntervalMinutes}
            onChange={(e) => update('pollIntervalMinutes', Number(e.target.value))}
          />
        </div>
        <div className="form-group">
          <label>
            <input
              type="checkbox"
              checked={form.minimizeToTray}
              onChange={(e) => update('minimizeToTray', e.target.checked)}
              style={{ width: 'auto', marginRight: '0.5rem' }}
            />
            Minimize to system tray (keep polling in background)
          </label>
        </div>
        <div className="form-group">
          <label>
            <input
              type="checkbox"
              checked={form.startMinimized}
              onChange={(e) => update('startMinimized', e.target.checked)}
              style={{ width: 'auto', marginRight: '0.5rem' }}
            />
            Start minimized to tray
          </label>
        </div>
        <div className="form-group">
          <label>
            <input
              type="checkbox"
              checked={form.trayNotifications}
              onChange={(e) => update('trayNotifications', e.target.checked)}
              style={{ width: 'auto', marginRight: '0.5rem' }}
            />
            Show desktop notifications from tray
          </label>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1.25rem' }}>
        <div className="section-title">App Updates</div>
        <div className="form-group">
          <label>
            <input
              type="checkbox"
              checked={form.autoUpdateEnabled}
              onChange={(e) => update('autoUpdateEnabled', e.target.checked)}
              style={{ width: 'auto', marginRight: '0.5rem' }}
            />
            Check for updates automatically (packaged builds)
          </label>
        </div>
        <div className="form-group">
          <label>Update feed URL (optional, generic provider)</label>
          <input
            value={form.updateFeedUrl}
            onChange={(e) => update('updateFeedUrl', e.target.value)}
            placeholder="https://releases.example.com/devflow-agent"
          />
        </div>
        {updateStatus && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            v{updateStatus.currentVersion}
            {updateStatus.message ? ` — ${updateStatus.message}` : ''}
          </p>
        )}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn-secondary" onClick={() => void window.devflow.update.check().then(setUpdateStatus)}>
            Check now
          </button>
          {updateStatus?.available && !updateStatus.downloaded && (
            <button type="button" className="btn-secondary" onClick={() => void window.devflow.update.download().then(setUpdateStatus)}>
              Download update
            </button>
          )}
          {updateStatus?.downloaded && (
            <button type="button" className="btn-primary" onClick={() => window.devflow.update.install()}>
              Restart & install
            </button>
          )}
        </div>
      </div>

      <div className="actions" style={{ marginTop: '1.25rem' }}>
        <button className="btn-primary" onClick={handleSave} disabled={saving}>
          Save Settings
        </button>
        <button className="btn-secondary" onClick={testJira} disabled={saving}>
          Test Jira
        </button>
        <button className="btn-secondary" onClick={testProvider} disabled={saving}>
          Test Git Provider
        </button>
        <button className="btn-secondary" onClick={testAll} disabled={saving}>
          Test All Connections
        </button>
      </div>

      {testResult && (
        <p style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          {testResult}
        </p>
      )}
    </div>
  )
}
