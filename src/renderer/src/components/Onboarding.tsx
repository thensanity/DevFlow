import { useState } from 'react'
import { AppConfig, DEFAULT_JQL } from '../../../shared/types'

interface Props {
  config: AppConfig
  onSave: (partial: Partial<AppConfig>) => Promise<void>
  onComplete: () => void
}

const STEPS = ['Welcome', 'Cursor AI', 'Jira', 'Repository', 'Verify', 'Done']

export default function Onboarding({ config, onSave, onComplete }: Props): JSX.Element {
  const [step, setStep] = useState(0)
  const [form, setForm] = useState<AppConfig>(config)
  const [saving, setSaving] = useState(false)
  const [testMsg, setTestMsg] = useState<string | null>(null)

  const update = <K extends keyof AppConfig>(key: K, value: AppConfig[K]): void => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const next = async (): Promise<void> => {
    setSaving(true)
    try {
      await onSave(form)
      if (step < STEPS.length - 1) setStep(step + 1)
      else {
        await window.devflow.setup.complete()
        onComplete()
      }
    } finally {
      setSaving(false)
    }
  }

  const browseRepo = async (): Promise<void> => {
    const path = await window.devflow.dialog.selectFolder()
    if (path) update('repoPath', path)
  }

  const runTests = async (): Promise<void> => {
    setTestMsg('Testing connections…')
    await onSave(form)
    try {
      const report = await window.devflow.health.check()
      setTestMsg(report.ready ? `All checks passed (${report.score}%)` : `Some checks failed (${report.score}%) — fix in Settings`)
    } catch (err) {
      setTestMsg(err instanceof Error ? err.message : 'Health check failed')
    }
  }

  return (
    <div className="onboarding">
      <div className="onboarding-card card">
        <div className="onboarding-steps">
          {STEPS.map((s, i) => (
            <span key={s} className={`onboarding-step ${i <= step ? 'active' : ''}`}>{s}</span>
          ))}
        </div>

        {step === 0 && (
          <>
            <h2>Welcome to DevFlow Agent</h2>
            <p>Set up Jira, Cursor AI, and your Git repo in a few steps. You can change everything later in Settings.</p>
          </>
        )}

        {step === 1 && (
          <>
            <h2>Cursor AI</h2>
            <div className="form-group">
              <label>Cursor API Key</label>
              <input type="password" value={form.cursorApiKey} onChange={(e) => update('cursorApiKey', e.target.value)} placeholder="cursor_..." />
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h2>Jira Connection</h2>
            <div className="form-group">
              <label>Base URL</label>
              <input value={form.jiraBaseUrl} onChange={(e) => update('jiraBaseUrl', e.target.value)} placeholder="https://your-domain.atlassian.net" />
            </div>
            <div className="form-group">
              <label>Email</label>
              <input value={form.jiraEmail} onChange={(e) => update('jiraEmail', e.target.value)} />
            </div>
            <div className="form-group">
              <label>API Token</label>
              <input type="password" value={form.jiraApiToken} onChange={(e) => update('jiraApiToken', e.target.value)} />
            </div>
            <div className="form-group">
              <label>Project Key</label>
              <input value={form.jiraProjectKey} onChange={(e) => update('jiraProjectKey', e.target.value)} />
            </div>
            <div className="form-group">
              <label>JQL</label>
              <textarea rows={2} value={form.jiraJql} onChange={(e) => update('jiraJql', e.target.value)} />
              <small style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>Default: {DEFAULT_JQL}</small>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h2>Git Repository</h2>
            <div className="form-group">
              <label>Local Repository Path</label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input value={form.repoPath} onChange={(e) => update('repoPath', e.target.value)} placeholder="C:/path/to/repo" />
                <button type="button" className="btn-secondary" onClick={() => void browseRepo()}>Browse</button>
              </div>
            </div>
            <div className="form-group">
              <label>Default Branch</label>
              <input value={form.gitDefaultBranch} onChange={(e) => update('gitDefaultBranch', e.target.value)} />
            </div>
          </>
        )}

        {step === 4 && (
          <>
            <h2>Verify connections</h2>
            <p>Run a live health check before you start. This tests Jira, Git, Cursor API, and your git provider.</p>
            <button type="button" className="btn-secondary" onClick={() => void runTests()} disabled={saving}>
              Test all connections
            </button>
            {testMsg && <p style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{testMsg}</p>}
          </>
        )}

        {step === 5 && (
          <>
            <h2>You&apos;re all set</h2>
            <p>Tag Jira tickets with <code>devflow-agent</code> and click <strong>Run Next Ticket</strong> on the Dashboard.</p>
            <ul className="onboarding-tips">
              <li>Health panel shows live connection status</li>
              <li>Cloud backend: configure in Settings for Jira webhooks</li>
              <li>Pre-flight checks run before every pipeline</li>
            </ul>
          </>
        )}

        <div className="actions" style={{ marginTop: '1.5rem' }}>
          {step > 0 && step < 5 && (
            <button className="btn-secondary" onClick={() => setStep(step - 1)} disabled={saving}>Back</button>
          )}
          <button className="btn-primary" onClick={() => void next()} disabled={saving}>
            {step === 5 ? 'Go to Dashboard' : step === 4 ? 'Continue' : step === 3 ? 'Verify' : 'Continue'}
          </button>
        </div>
      </div>
    </div>
  )
}
