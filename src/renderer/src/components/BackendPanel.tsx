import { useEffect, useState } from 'react'
import {
  BackendAuditEntry,
  BackendConnectionStatus,
  BackendJob,
  BackendServerEvent
} from '../../../shared/types'

export default function BackendPanel(): JSX.Element {
  const [status, setStatus] = useState<BackendConnectionStatus | null>(null)
  const [jobs, setJobs] = useState<BackendJob[]>([])
  const [audit, setAudit] = useState<BackendAuditEntry[]>([])
  const [liveEvents, setLiveEvents] = useState<BackendServerEvent[]>([])
  const [adminMsg, setAdminMsg] = useState<string | null>(null)
  const [showAudit, setShowAudit] = useState(false)
  const [triggerKey, setTriggerKey] = useState('')
  const [workerStatus, setWorkerStatus] = useState<{ registered: boolean; busy: boolean } | null>(null)

  const refresh = async (): Promise<void> => {
    try {
      const s = await window.devflow.backend.test()
      setStatus(s)
      if (s.connected) {
        setJobs(await window.devflow.backend.jobs())
        setWorkerStatus(await window.devflow.backend.workerStatus())
      }
    } catch {
      setStatus({ connected: false, url: '', workerRegistered: false, error: 'Failed to connect' })
    }
  }

  useEffect(() => {
    void refresh()
    const interval = setInterval(refresh, 20000)
    const unsub = window.devflow.backend.onEvent((event) => {
      setLiveEvents((prev) => [event, ...prev].slice(0, 12))
      if (event.type === 'job_created' || event.type === 'job_updated' || event.type === 'job_completed') {
        void refresh()
      }
    })
    return () => {
      clearInterval(interval)
      unsub()
    }
  }, [])

  const runAdmin = async (action: () => Promise<unknown>, label: string): Promise<void> => {
    setAdminMsg(null)
    try {
      await action()
      setAdminMsg(label)
      await refresh()
      if (showAudit) setAudit(await window.devflow.backend.audit(30))
    } catch (err) {
      setAdminMsg(err instanceof Error ? err.message : String(err))
    }
  }

  if (!status?.connected) {
    return (
      <div className="card backend-panel" style={{ marginTop: '1.25rem' }}>
        <div className="section-title">Cloud Backend</div>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          {status?.error ?? 'Not connected — enable in Settings → Cloud Backend and set URL + API key.'}
        </p>
        <button className="btn-secondary" style={{ marginTop: '0.5rem' }} onClick={() => void refresh()}>
          Retry connection
        </button>
      </div>
    )
  }

  return (
    <div className="card backend-panel" style={{ marginTop: '1.25rem' }}>
      <div className="health-header">
        <div>
          <div className="section-title">Cloud Backend</div>
          <div className="health-score">
            <span className="badge badge-success">Connected</span>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              tenant: {status.tenantId ?? 'default'} · {status.stats?.jobsPending ?? 0} pending ·{' '}
              {status.stats?.jobsRunning ?? 0} running · {status.stats?.workersOnline ?? 0} workers
              {workerStatus?.registered && <> · worker {workerStatus.busy ? 'busy' : 'idle'}</>}
            </span>
          </div>
        </div>
        <button className="btn-secondary" onClick={() => void refresh()}>Refresh</button>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
        <input
          placeholder="PROJ-123"
          value={triggerKey}
          onChange={(e) => setTriggerKey(e.target.value.toUpperCase())}
          style={{ flex: '1', minWidth: '120px' }}
        />
        <button
          className="btn-primary"
          disabled={!triggerKey.trim()}
          onClick={() =>
            void runAdmin(
              () => window.devflow.backend.trigger(triggerKey.trim()),
              `Queued ${triggerKey.trim()}`
            )
          }
        >
          Queue job
        </button>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
        <button className="btn-secondary" onClick={() => void runAdmin(() => window.devflow.backend.releaseStuck(), 'Stuck jobs released')}>
          Release stuck
        </button>
        <button className="btn-secondary" onClick={() => void runAdmin(() => window.devflow.backend.cleanup(), 'Old jobs cleaned up')}>
          Cleanup old
        </button>
        <button
          className="btn-secondary"
          onClick={async () => {
            setShowAudit(true)
            setAudit(await window.devflow.backend.audit(30))
          }}
        >
          Audit log
        </button>
      </div>

      {adminMsg && <p style={{ fontSize: '0.8rem', marginTop: '0.5rem', color: 'var(--text-muted)' }}>{adminMsg}</p>}

      {liveEvents.length > 0 && (
        <div style={{ marginTop: '0.75rem' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>Live events (SSE)</div>
          <div style={{ fontSize: '0.8rem', maxHeight: '120px', overflow: 'auto' }}>
            {liveEvents.map((e, i) => (
              <div key={`${e.timestamp}-${i}`}>
                <code>{e.type}</code>
                {e.job?.issueKey && <> · {e.job.issueKey}</>}
                {e.message && <> — {e.message}</>}
              </div>
            ))}
          </div>
        </div>
      )}

      {jobs.length > 0 && (
        <div className="history-table-wrap" style={{ marginTop: '0.75rem' }}>
          <table className="history-table">
            <thead>
              <tr>
                <th>Job</th>
                <th>Ticket</th>
                <th>Status</th>
                <th>Progress</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.slice(0, 8).map((j) => (
                <tr key={j.id}>
                  <td><code>{j.id.slice(0, 8)}</code></td>
                  <td>{j.issueKey}</td>
                  <td>
                    <span className={`badge badge-${j.status === 'completed' ? 'success' : j.status === 'failed' ? 'error' : 'info'}`}>
                      {j.status}
                    </span>
                  </td>
                  <td style={{ fontSize: '0.75rem' }}>
                    {j.progress?.length ? j.progress[j.progress.length - 1].message.slice(0, 40) : '—'}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {(j.status === 'failed' || j.status === 'cancelled') && (
                      <button className="btn-link" onClick={() => void runAdmin(() => window.devflow.backend.retry(j.id), `Retried ${j.issueKey}`)}>
                        Retry
                      </button>
                    )}
                    {j.status === 'pending' && (
                      <button className="btn-link" onClick={() => void runAdmin(() => window.devflow.backend.cancel(j.id), `Cancelled ${j.issueKey}`)}>
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showAudit && audit.length > 0 && (
        <div className="history-table-wrap" style={{ marginTop: '0.75rem' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>Audit log</div>
          <table className="history-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Type</th>
                <th>Action</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {audit.map((a) => (
                <tr key={a.id}>
                  <td>{new Date(a.timestamp).toLocaleTimeString()}</td>
                  <td>{a.type}</td>
                  <td>{a.action}</td>
                  <td>{a.issueKey ?? a.detail ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
