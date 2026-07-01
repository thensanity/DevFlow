import { app, shell, BrowserWindow, ipcMain, dialog } from 'electron'
import { join } from 'path'
import { getConfig, saveConfig, isConfigValid } from './store/config.store'
import { OrchestratorService } from './services/orchestrator.service'
import { pipelineLock, isCloudWorkerMode } from './services/pipeline-lock.service'
import { TrayService, setupMinimizeToTray } from './services/tray.service'
import { WebhookService } from './services/webhook.service'
import { SchedulerService } from './services/scheduler.service'
import { PipelineQueueService } from './services/queue.service'
import { computeAnalytics } from './services/analytics.service'
import { HealthService } from './services/health.service'
import { exportConfigFull, importConfig } from './services/config-io.service'
import { BackendClient } from './services/backend-client.service'
import { BackendWorkerService } from './services/backend-worker.service'
import {
  restartBackendEventStream,
  stopBackendEventStream
} from './services/backend-events.service'
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateStatus,
  initAutoUpdater,
  installUpdate,
  restartAutoUpdater
} from './services/update.service'
import { resolveApproval, getPendingApproval, cancelApproval } from './services/approval.service'
import {
  getPipelineHistory,
  clearPipelineHistory,
  deleteHistoryEntry
} from './store/history.store'
import { AppConfig, CreateTicketInput, issuePassesFilters } from '../shared/types'

let mainWindow: BrowserWindow | null = null
let orchestrator: OrchestratorService | null = null
let pollTimer: ReturnType<typeof setInterval> | null = null
let trayService: TrayService | null = null
const webhookService = new WebhookService()
const schedulerService = new SchedulerService()
const pipelineQueue = new PipelineQueueService()
const backendWorker = new BackendWorkerService()
let lastPollAt: string | undefined
let pendingTicketCount = 0

const isDev = !app.isPackaged
;(app as typeof app & { isQuitting?: boolean }).isQuitting = false

function createOrchestrator(): OrchestratorService {
  return new OrchestratorService(getConfig())
}

function showWindow(): void {
  if (!mainWindow) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

async function refreshTrayStatus(): Promise<void> {
  await trayService?.refreshMenu()
}

async function getTrayStatus() {
  const config = getConfig()
  return {
    polling: config.autoRunPipeline,
    pipelineRunning: pipelineLock.isLocked() || orchestrator?.isRunning() === true,
    lastPollAt,
    pendingTickets: pendingTicketCount,
    queueLength: pipelineQueue.getStatus(config).length
  }
}

async function runPipelineForIssue(issueKey: string) {
  orchestrator = createOrchestrator()
  const issue = await orchestrator.getJiraService().getIssue(issueKey)
  const result = await orchestrator.runPipelineForIssue(issue)
  void refreshTrayStatus()
  return result
}

function setupAdvancedServices(): void {
  pipelineQueue.setProcessor(async (issue) => {
    await runPipelineForIssue(issue.key)
  })

  webhookService.setHandler(async (issueKey) => {
    const config = getConfig()
    if (!isConfigValid(config).valid) return
    orchestrator = createOrchestrator()
    const issue = await orchestrator.getJiraService().getIssue(issueKey)
    if (!issuePassesFilters(issue, config)) return
    if (config.batchQueueEnabled) {
      pipelineQueue.enqueue(issue, config)
    } else {
      await runPipelineForIssue(issueKey)
    }
    trayService?.notify('DevFlow Agent', `Webhook triggered pipeline for ${issueKey}`)
  })

  schedulerService.setHandler(async () => {
    const config = getConfig()
    if (!isConfigValid(config).valid) return
    if (isCloudWorkerMode(config)) return
    if (pipelineLock.isLocked()) return
    orchestrator = createOrchestrator()
    const issues = await orchestrator.getJiraService().fetchPendingIssues(5)
    const filtered = issues.filter((i) => issuePassesFilters(i, config))
    pendingTicketCount = filtered.length
    if (filtered.length === 0) return
    trayService?.notify('DevFlow Agent', `Cron: running pipeline for ${filtered[0].key}`)
    if (config.batchQueueEnabled && filtered.length > 1) {
      pipelineQueue.enqueueMany(filtered, config)
      await runPipelineForIssue(filtered[0].key)
    } else {
      await runPipelineForIssue(filtered[0].key)
    }
    void refreshTrayStatus()
  })
}

async function restartBackendWorker(): Promise<void> {
  backendWorker.restart()
  restartBackendEventStream()
  restartAutoUpdater()
}

async function restartAdvancedServices(): Promise<void> {
  const config = getConfig()
  await webhookService.stop()
  schedulerService.stop()
  if (config.webhookEnabled && !config.backendEnabled) {
    try {
      await webhookService.start(config)
    } catch {
      // port in use etc.
    }
  }
  schedulerService.restart(config)
  restartBackendWorker()
}

async function pollOnce(fromTimer = false): Promise<void> {
  if (pipelineLock.isLocked()) return
  const config = getConfig()
  if (!isConfigValid(config).valid) return

  try {
    orchestrator = createOrchestrator()
    if (fromTimer) lastPollAt = new Date().toISOString()

    const issues = await orchestrator.getJiraService().fetchPendingIssues(10)
    const filtered = issues.filter((i) => issuePassesFilters(i, config))
    pendingTicketCount = filtered.length
    await refreshTrayStatus()

    if (config.autoRunPipeline && filtered.length > 0 && !isCloudWorkerMode(config)) {
      trayService?.notify('DevFlow Agent', `Running pipeline for ${filtered[0].key}`)
      if (config.batchQueueEnabled && filtered.length > 1) {
        pipelineQueue.enqueueMany(filtered.slice(1), config)
      }
      await orchestrator.runPipelineForIssue(filtered[0])
      await refreshTrayStatus()
    }
  } catch {
    if (fromTimer && getConfig().trayNotifications) {
      trayService?.notify('DevFlow Agent', 'Poll failed — check Settings')
    }
  }
}

function startPolling(): void {
  stopPolling()
  const config = getConfig()
  if (!config.autoRunPipeline) return
  const intervalMs = Math.max(config.pollIntervalMinutes, 1) * 60 * 1000
  void pollOnce(true)
  pollTimer = setInterval(() => void pollOnce(true), intervalMs)
}

function stopPolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function createWindow(): void {
  const config = getConfig()
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    title: 'DevFlow Agent',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    if (!config.startMinimized) mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (trayService) setupMinimizeToTray(mainWindow, trayService)

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('config:get', () => getConfig())

  ipcMain.handle('config:save', async (_event, partial: Partial<AppConfig>) => {
    const saved = saveConfig(partial)
    stopPolling()
    startPolling()
    await restartAdvancedServices()
    void refreshTrayStatus()
    return saved
  })

  ipcMain.handle('config:validate', () => isConfigValid(getConfig()))

  ipcMain.handle('config:export', async () => {
    const { filePath, canceled } = await dialog.showSaveDialog({
      title: 'Export DevFlow Config',
      defaultPath: 'devflow-config.json',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (canceled || !filePath) return null
    exportConfigFull(filePath)
    return filePath
  })

  ipcMain.handle('config:import', async () => {
    const { filePaths, canceled } = await dialog.showOpenDialog({
      title: 'Import DevFlow Config',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile']
    })
    if (canceled || !filePaths[0]) return null
    const config = importConfig(filePaths[0])
    await restartAdvancedServices()
    return config
  })

  ipcMain.handle('jira:test', async () => {
    orchestrator = createOrchestrator()
    return orchestrator.getJiraService().testConnection()
  })

  ipcMain.handle('jira:fetch', async () => {
    orchestrator = createOrchestrator()
    const config = getConfig()
    const issues = await orchestrator.getJiraService().fetchPendingIssues()
    const filtered = issues.filter((i) => issuePassesFilters(i, config))
    const enriched = orchestrator.enrichIssues(filtered)
    pendingTicketCount = enriched.length
    void refreshTrayStatus()
    return enriched
  })

  ipcMain.handle('jira:create', async (_event, input: CreateTicketInput) => {
    orchestrator = createOrchestrator()
    return orchestrator.getJiraService().createTicket(input)
  })

  ipcMain.handle('jira:create-from-spec', async (_event, spec: string) => {
    orchestrator = createOrchestrator()
    return orchestrator.createTicketFromSpec(spec)
  })

  ipcMain.handle('git:status', async () => {
    orchestrator = createOrchestrator()
    return orchestrator.getGitService().getStatus()
  })

  ipcMain.handle('cicd:info', async () => {
    orchestrator = createOrchestrator()
    return orchestrator.getCICDService().getWorkflowInfo()
  })

  ipcMain.handle('cicd:install', async () => {
    orchestrator = createOrchestrator()
    return orchestrator.getCICDService().installWorkflow()
  })

  ipcMain.handle('cicd:deploy', async () => {
    orchestrator = createOrchestrator()
    return orchestrator.getCICDService().deployWorkflowToRepo()
  })

  ipcMain.handle('cicd:wire-secrets', async () => {
    orchestrator = createOrchestrator()
    return orchestrator.getCICDService().wireSecrets()
  })

  ipcMain.handle('cicd:test-provider', async () => {
    orchestrator = createOrchestrator()
    return orchestrator.getCICDService().testProviderConnection()
  })

  ipcMain.handle('pipeline:run', async (_event, issueKey: string) => runPipelineForIssue(issueKey))

  ipcMain.handle('pipeline:run-next', async () => {
    orchestrator = createOrchestrator()
    const result = await orchestrator.detectAndRunNext()
    void refreshTrayStatus()
    return result
  })

  ipcMain.handle('pipeline:run-batch', async () => {
    orchestrator = createOrchestrator()
    const config = getConfig()
    const issues = await orchestrator.getJiraService().fetchPendingIssues(config.maxQueueSize)
    const filtered = issues.filter((i) => issuePassesFilters(i, config))
    if (filtered.length === 0) return { enqueued: 0 }
    pipelineQueue.enqueueMany(filtered.slice(1), config)
    await orchestrator.runPipelineForIssue(filtered[0])
    void refreshTrayStatus()
    return { enqueued: filtered.length }
  })

  ipcMain.handle('pipeline:is-running', () => pipelineLock.isLocked())

  ipcMain.handle('approval:resolve', (_event, approved: boolean) => {
    resolveApproval(approved)
  })

  ipcMain.handle('approval:pending', () => getPendingApproval())

  ipcMain.handle('approval:cancel', () => cancelApproval())

  ipcMain.handle('history:list', (_event, limit?: number) => getPipelineHistory(limit))

  ipcMain.handle('history:clear', () => clearPipelineHistory())

  ipcMain.handle('history:delete', (_event, id: string) => deleteHistoryEntry(id))

  ipcMain.handle('analytics:get', () => computeAnalytics())

  ipcMain.handle('webhook:status', () => {
    const config = getConfig()
    const s = webhookService.getStatus(config)
    return { enabled: config.webhookEnabled, ...s }
  })

  ipcMain.handle('scheduler:status', () => schedulerService.getStatus(getConfig()))

  ipcMain.handle('queue:status', () => pipelineQueue.getStatus(getConfig()))

  ipcMain.handle('queue:clear', () => pipelineQueue.clear())

  ipcMain.handle('tray:status', () => getTrayStatus())

  ipcMain.handle('health:check', async () => {
    return new HealthService().runFullCheck(getConfig())
  })

  ipcMain.handle('dialog:select-folder', async () => {
    const { filePaths, canceled } = await dialog.showOpenDialog({
      title: 'Select Git Repository',
      properties: ['openDirectory']
    })
    if (canceled || !filePaths[0]) return null
    return filePaths[0]
  })

  ipcMain.handle('setup:complete', () => saveConfig({ setupComplete: true }))

  ipcMain.handle('backend:test', async () => {
    return new BackendClient(getConfig()).testConnection()
  })

  ipcMain.handle('backend:stats', async () => {
    return new BackendClient(getConfig()).getStats()
  })

  ipcMain.handle('backend:jobs', async () => {
    return new BackendClient(getConfig()).listJobs()
  })

  ipcMain.handle('backend:trigger', async (_event, issueKey: string) => {
    return new BackendClient(getConfig()).triggerJob(issueKey)
  })

  ipcMain.handle('backend:retry', async (_event, jobId: string) => {
    return new BackendClient(getConfig()).retryJob(jobId)
  })

  ipcMain.handle('backend:cancel', async (_event, jobId: string) => {
    return new BackendClient(getConfig()).cancelJob(jobId)
  })

  ipcMain.handle('backend:release-stuck', async () => {
    return new BackendClient(getConfig()).releaseStuckJobs()
  })

  ipcMain.handle('backend:cleanup', async () => {
    return new BackendClient(getConfig()).cleanupJobs()
  })

  ipcMain.handle('backend:worker-status', () => ({
    registered: backendWorker.isWorkerRegistered(),
    busy: backendWorker.isBusy()
  }))

  ipcMain.handle('backend:audit', async (_event, limit?: number) => {
    return new BackendClient(getConfig()).getAuditLog(limit ?? 50)
  })

  ipcMain.handle('update:status', () => getUpdateStatus())
  ipcMain.handle('update:check', async () => checkForUpdates())
  ipcMain.handle('update:download', async () => downloadUpdate())
  ipcMain.handle('update:install', () => installUpdate())
}

app.whenReady().then(() => {
  setupAdvancedServices()

  trayService = new TrayService({
    onShow: showWindow,
    onRunNext: async () => {
      orchestrator = createOrchestrator()
      await orchestrator.detectAndRunNext()
      await refreshTrayStatus()
    },
    onQuit: () => {
      ;(app as typeof app & { isQuitting?: boolean }).isQuitting = true
      app.quit()
    },
    getStatus: getTrayStatus
  })
  trayService.init()

  registerIpcHandlers()
  initAutoUpdater()
  createWindow()
  startPolling()
  void restartAdvancedServices()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
    else showWindow()
  })
})

app.on('window-all-closed', () => {
  const config = getConfig()
  if (config.minimizeToTray) return
  stopPolling()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  ;(app as typeof app & { isQuitting?: boolean }).isQuitting = true
  stopPolling()
  backendWorker.stop()
  stopBackendEventStream()
  schedulerService.stop()
  void webhookService.stop()
  trayService?.destroy()
})
