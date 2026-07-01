import { useEffect, useState } from 'react'
import { HealthReport } from '../../../shared/types'

export default function HealthPanel(): JSX.Element {
  const [report, setReport] = useState<HealthReport | null>(null)
  const [loading, setLoading] = useState(false)

  const check = async (): Promise<void> => {
    setLoading(true)
    try {
      setReport(await window.devflow.health.check())
    } catch {
      setReport(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void check()
    const interval = setInterval(check, 60000)
    return () => clearInterval(interval)
  }, [])

  const items = [
    { key: 'config', label: 'Config' },
    { key: 'jira', label: 'Jira' },
    { key: 'git', label: 'Git' },
    { key: 'cursor', label: 'Cursor' },
    { key: 'provider', label: 'Provider' },
    ...(report?.checks.backend ? [{ key: 'backend' as const, label: 'Cloud Backend' }] : [])
  ]

  if (!report) {
    return (
      <div className="card health-panel">
        <div className="section-title">System Health</div>
        <button className="btn-secondary" onClick={() => void check()} disabled={loading}>
          {loading ? 'Checking…' : 'Run Health Check'}
        </button>
      </div>
    )
  }

  return (
    <div className="card health-panel">
      <div className="health-header">
        <div>
          <div className="section-title">System Health</div>
          <div className="health-score">
            <span className={report.ready ? 'score-ready' : 'score-warn'}>{report.score}%</span>
            {report.ready ? (
              <span className="badge badge-success">Ready to run</span>
            ) : (
              <span className="badge badge-warning">Needs attention</span>
            )}
          </div>
        </div>
        <button className="btn-secondary" onClick={() => void check()} disabled={loading}>
          {loading ? '…' : 'Refresh'}
        </button>
      </div>
      <div className="health-grid">
        {items.map(({ key, label }) => {
          const c = report.checks[key as keyof typeof report.checks]
          if (!c) return null
          return (
            <div key={key} className={`health-item ${c.ok ? 'ok' : 'fail'}`}>
              <div className="health-item-label">{label}</div>
              <div className="health-item-msg">{c.message}</div>
              {c.detail && <div className="health-item-detail">{c.detail}</div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
