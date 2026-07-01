import { PipelineProgress } from '../../../shared/types'

interface Props {
  progress: PipelineProgress | null
}

const STAGES = ['preflight', 'generating', 'reviewing', 'committing', 'pushing', 'completed']

export default function PipelineProgressBar({ progress }: Props): JSX.Element | null {
  if (!progress || progress.stage === 'idle') return null

  return (
    <div className="card pipeline-progress">
      <div className="progress-header">
        <span className="section-title" style={{ margin: 0 }}>Pipeline Progress</span>
        <span className="progress-percent">{progress.percent}%</span>
      </div>
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${progress.percent}%` }} />
      </div>
      <p className="progress-label">{progress.label}</p>
      <div className="progress-stages">
        {STAGES.map((s) => (
          <span
            key={s}
            className={`progress-stage ${progress.percent >= stageMin(s) ? 'done' : ''} ${progress.stage === s ? 'active' : ''}`}
          >
            {s}
          </span>
        ))}
      </div>
    </div>
  )
}

function stageMin(stage: string): number {
  const map: Record<string, number> = {
    preflight: 5,
    generating: 35,
    reviewing: 55,
    committing: 75,
    pushing: 85,
    completed: 100
  }
  return map[stage] ?? 0
}
