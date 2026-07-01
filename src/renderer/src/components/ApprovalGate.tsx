import { ApprovalRequest } from '../../../shared/types'

interface Props {
  request: ApprovalRequest
  onApprove: () => void
  onReject: () => void
}

export default function ApprovalGate({ request, onApprove, onReject }: Props): JSX.Element {
  return (
    <div className="modal-overlay">
      <div className="modal card">
        <div className="section-title">Approval Required — {request.issueKey}</div>
        <p style={{ fontWeight: 500, marginBottom: '0.75rem' }}>{request.summary}</p>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
          Branch: <code>{request.branchName}</code>
        </p>
        <p style={{ fontSize: '0.85rem', marginBottom: '1rem' }}>{request.reviewSummary}</p>
        <div className="form-group">
          <label>Diff Preview</label>
          <pre className="diff-preview">{request.diffPreview}</pre>
        </div>
        <div className="actions">
          <button className="btn-primary" onClick={onApprove}>Approve & Push</button>
          <button className="btn-danger" onClick={onReject}>Reject</button>
        </div>
      </div>
    </div>
  )
}
