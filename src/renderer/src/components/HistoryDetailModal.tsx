import { PipelineHistoryEntry } from '../../../shared/types'

interface Props {
  entry: PipelineHistoryEntry
  onClose: () => void
}

export default function HistoryDetailModal({ entry, onClose }: Props): JSX.Element {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '720px', maxHeight: '85vh', overflow: 'auto' }}>
        <div className="health-header">
          <div>
            <div className="section-title">{entry.issueKey} — Pipeline Run</div>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              {entry.success ? 'Success' : 'Failed'} · {entry.branchName}
            </div>
          </div>
          <button className="btn-secondary" onClick={onClose}>Close</button>
        </div>

        {entry.error && (
          <div style={{ marginTop: '0.75rem', color: 'var(--error)' }}>{entry.error}</div>
        )}

        <div style={{ marginTop: '1rem' }}>
          <div className="section-title" style={{ fontSize: '0.9rem' }}>Review</div>
          <p style={{ fontSize: '0.85rem' }}>{entry.review.summary}</p>
          {entry.review.findings.length > 0 && (
            <ul style={{ fontSize: '0.8rem' }}>
              {entry.review.findings.map((f, i) => (
                <li key={i}>
                  [{f.severity}] {f.file ? `${f.file}: ` : ''}{f.message}
                </li>
              ))}
            </ul>
          )}
        </div>

        {entry.diffPreview && (
          <div style={{ marginTop: '1rem' }}>
            <div className="section-title" style={{ fontSize: '0.9rem' }}>Diff preview</div>
            <pre style={{ fontSize: '0.75rem', overflow: 'auto', maxHeight: '200px', background: 'var(--bg-muted)', padding: '0.5rem' }}>
              {entry.diffPreview}
            </pre>
          </div>
        )}

        <div style={{ marginTop: '1rem' }}>
          <div className="section-title" style={{ fontSize: '0.9rem' }}>Stages</div>
          <div className="history-table-wrap">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Stage</th>
                  <th>Message</th>
                  <th>OK</th>
                </tr>
              </thead>
              <tbody>
                {entry.stages.map((s, i) => (
                  <tr key={i}>
                    <td>{s.stage}</td>
                    <td>{s.message}</td>
                    <td>{s.success ? '✓' : '✗'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
