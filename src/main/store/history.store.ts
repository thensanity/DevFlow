import { randomUUID } from 'crypto'
import Store from 'electron-store'
import { PipelineHistoryEntry, PipelineRunResult } from '@shared/types'

const MAX_HISTORY = 200

const store = new Store<{ history: PipelineHistoryEntry[] }>({
  name: 'devflow-history',
  defaults: { history: [] }
})

export function savePipelineRun(
  result: PipelineRunResult,
  startedAt: string
): PipelineHistoryEntry {
  const entry: PipelineHistoryEntry = {
    ...result,
    id: result.id ?? randomUUID(),
    startedAt,
    finishedAt: new Date().toISOString()
  }
  const history = [entry, ...store.get('history')].slice(0, MAX_HISTORY)
  store.set('history', history)
  return entry
}

export function getPipelineHistory(limit = 50): PipelineHistoryEntry[] {
  return store.get('history').slice(0, limit)
}

export function clearPipelineHistory(): void {
  store.set('history', [])
}

export function deleteHistoryEntry(id: string): void {
  store.set(
    'history',
    store.get('history').filter((h) => h.id !== id)
  )
}
