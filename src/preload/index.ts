import { contextBridge, ipcRenderer } from 'electron'
import { AppConfig, ApprovalRequest, CreateTicketInput, PipelineStageLog } from '../shared/types'

const api = {
  config: {
    get: (): Promise<AppConfig> => ipcRenderer.invoke('config:get'),
    save: (partial: Partial<AppConfig>): Promise<AppConfig> =>
      ipcRenderer.invoke('config:save', partial),
    validate: (): Promise<{ valid: boolean; missing: string[] }> =>
      ipcRenderer.invoke('config:validate'),
    export: (): Promise<string | null> => ipcRenderer.invoke('config:export'),
    import: (): Promise<AppConfig | null> => ipcRenderer.invoke('config:import')
  },
  jira: {
    test: (): Promise<boolean> => ipcRenderer.invoke('jira:test'),
    fetch: () => ipcRenderer.invoke('jira:fetch'),
    create: (input: CreateTicketInput) => ipcRenderer.invoke('jira:create', input),
    createFromSpec: (spec: string) => ipcRenderer.invoke('jira:create-from-spec', spec)
  },
  git: {
    status: () => ipcRenderer.invoke('git:status')
  },
  cicd: {
    info: () => ipcRenderer.invoke('cicd:info'),
    install: () => ipcRenderer.invoke('cicd:install'),
    deploy: () => ipcRenderer.invoke('cicd:deploy'),
    wireSecrets: () => ipcRenderer.invoke('cicd:wire-secrets'),
    testProvider: () => ipcRenderer.invoke('cicd:test-provider')
  },
  pipeline: {
    run: (issueKey: string) => ipcRenderer.invoke('pipeline:run', issueKey),
    runNext: () => ipcRenderer.invoke('pipeline:run-next'),
    runBatch: () => ipcRenderer.invoke('pipeline:run-batch'),
    isRunning: () => ipcRenderer.invoke('pipeline:is-running'),
    onProgress: (callback: (log: PipelineStageLog) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, log: PipelineStageLog): void =>
        callback(log)
      ipcRenderer.on('pipeline:progress', handler)
      return () => ipcRenderer.removeListener('pipeline:progress', handler)
    },
    onProgressBar: (callback: (progress: import('../shared/types').PipelineProgress) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: import('../shared/types').PipelineProgress): void =>
        callback(progress)
      ipcRenderer.on('pipeline:progress-bar', handler)
      return () => ipcRenderer.removeListener('pipeline:progress-bar', handler)
    }
  },
  approval: {
    resolve: (approved: boolean) => ipcRenderer.invoke('approval:resolve', approved),
    pending: () => ipcRenderer.invoke('approval:pending'),
    cancel: () => ipcRenderer.invoke('approval:cancel'),
    onRequested: (callback: (req: ApprovalRequest) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, req: ApprovalRequest): void =>
        callback(req)
      ipcRenderer.on('approval:requested', handler)
      return () => ipcRenderer.removeListener('approval:requested', handler)
    }
  },
  history: {
    list: (limit?: number) => ipcRenderer.invoke('history:list', limit),
    clear: () => ipcRenderer.invoke('history:clear'),
    delete: (id: string) => ipcRenderer.invoke('history:delete', id)
  },
  analytics: {
    get: () => ipcRenderer.invoke('analytics:get')
  },
  webhook: {
    status: () => ipcRenderer.invoke('webhook:status')
  },
  scheduler: {
    status: () => ipcRenderer.invoke('scheduler:status')
  },
  queue: {
    status: () => ipcRenderer.invoke('queue:status'),
    clear: () => ipcRenderer.invoke('queue:clear')
  },
  tray: {
    status: () => ipcRenderer.invoke('tray:status')
  },
  dialog: {
    selectFolder: () => ipcRenderer.invoke('dialog:select-folder')
  },
  health: {
    check: () => ipcRenderer.invoke('health:check')
  },
  backend: {
    test: () => ipcRenderer.invoke('backend:test'),
    stats: () => ipcRenderer.invoke('backend:stats'),
    jobs: () => ipcRenderer.invoke('backend:jobs'),
    trigger: (issueKey: string) => ipcRenderer.invoke('backend:trigger', issueKey),
    retry: (jobId: string) => ipcRenderer.invoke('backend:retry', jobId),
    cancel: (jobId: string) => ipcRenderer.invoke('backend:cancel', jobId),
    releaseStuck: () => ipcRenderer.invoke('backend:release-stuck'),
    cleanup: () => ipcRenderer.invoke('backend:cleanup'),
    audit: (limit?: number) => ipcRenderer.invoke('backend:audit', limit),
    workerStatus: () => ipcRenderer.invoke('backend:worker-status'),
    onEvent: (callback: (event: unknown) => void) => {
      const handler = (_: Electron.IpcRendererEvent, event: unknown) => callback(event)
      ipcRenderer.on('backend:event', handler)
      return () => ipcRenderer.removeListener('backend:event', handler)
    }
  },
  setup: {
    complete: () => ipcRenderer.invoke('setup:complete')
  },
  update: {
    status: () => ipcRenderer.invoke('update:status'),
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    onStatus: (callback: (status: unknown) => void) => {
      const handler = (_: Electron.IpcRendererEvent, status: unknown) => callback(status)
      ipcRenderer.on('update:status', handler)
      return () => ipcRenderer.removeListener('update:status', handler)
    }
  }
}

contextBridge.exposeInMainWorld('devflow', api)
