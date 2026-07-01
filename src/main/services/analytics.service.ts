import { PipelineHistoryEntry } from '@shared/types'
import { getPipelineHistory } from '@main/store/history.store'

export function computeAnalytics(): {
  totalRuns: number
  successRate: number
  avgDurationMs: number
  runsToday: number
  failedToday: number
  lastRunAt?: string
} {
  const history = getPipelineHistory(200)
  const today = new Date().toDateString()
  const todayRuns = history.filter((h) => new Date(h.finishedAt).toDateString() === today)
  const successful = history.filter((h) => h.success)
  const durations = history.filter((h) => h.durationMs).map((h) => h.durationMs!)

  return {
    totalRuns: history.length,
    successRate: history.length ? Math.round((successful.length / history.length) * 100) : 0,
    avgDurationMs: durations.length
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : 0,
    runsToday: todayRuns.length,
    failedToday: todayRuns.filter((h) => !h.success).length,
    lastRunAt: history[0]?.finishedAt
  }
}

export function formatDuration(ms: number): string {
  if (ms < 60000) return `${Math.round(ms / 1000)}s`
  return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`
}
