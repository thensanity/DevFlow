import { useState } from 'react'

interface Props {
  configValid: boolean
  onCreated: () => void
}

export default function CreateTicket({ configValid, onCreated }: Props): JSX.Element {
  const [spec, setSpec] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleAICreate = async (): Promise<void> => {
    if (!spec.trim()) return
    setLoading(true)
    setError(null)
    setResult(null)
    try {
      const issue = await window.devflow.jira.createFromSpec(spec)
      setResult(`Created ${issue.key}: ${issue.summary}`)
      setSpec('')
      await onCreated()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  const handleManualCreate = async (): Promise<void> => {
    if (!spec.trim()) return
    setLoading(true)
    setError(null)
    setResult(null)
    try {
      const lines = spec.split('\n')
      const summary = lines[0] || 'New task'
      const description = lines.slice(1).join('\n') || spec
      const issue = await window.devflow.jira.create({ summary, description })
      setResult(`Created ${issue.key}: ${issue.summary}`)
      setSpec('')
      await onCreated()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ maxWidth: 720 }}>
      <div className="card">
        <div className="section-title">Self-Writing Jira Ticket</div>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
          Paste a feature spec, bug report, or meeting notes. DevFlow Agent uses AI to draft a
          structured Jira ticket and creates it in your project automatically.
        </p>

        <div className="form-group">
          <label>Specification or Notes</label>
          <textarea
            rows={12}
            value={spec}
            onChange={(e) => setSpec(e.target.value)}
            placeholder={`Example:\n\nAdd dark mode toggle to settings page.\n- User can switch between light and dark themes\n- Preference persists in localStorage\n- Respect system preference by default`}
            disabled={!configValid}
          />
        </div>

        <div className="actions">
          <button
            className="btn-primary"
            onClick={handleAICreate}
            disabled={loading || !configValid || !spec.trim()}
          >
            {loading ? 'Creating…' : 'AI Draft & Create Ticket'}
          </button>
          <button
            className="btn-secondary"
            onClick={handleManualCreate}
            disabled={loading || !configValid || !spec.trim()}
          >
            Create Manually (first line = title)
          </button>
        </div>

        {result && (
          <p style={{ marginTop: '0.75rem', color: 'var(--success)', fontSize: '0.85rem' }}>
            {result}
          </p>
        )}
        {error && (
          <p style={{ marginTop: '0.75rem', color: 'var(--error)', fontSize: '0.85rem' }}>
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
