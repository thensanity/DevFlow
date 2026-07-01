import { app, BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import { getConfig } from '../store/config.store'
import { UpdateStatus } from '@shared/types'

let status: UpdateStatus = {
  checking: false,
  available: false,
  downloaded: false,
  currentVersion: app.getVersion()
}

function broadcast(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('update:status', getUpdateStatus())
  }
}

export function getUpdateStatus(): UpdateStatus {
  return { ...status, currentVersion: app.getVersion() }
}

export function initAutoUpdater(): void {
  status.currentVersion = app.getVersion()

  if (!app.isPackaged) {
    status.message = 'Auto-update runs in packaged builds only'
    return
  }

  const config = getConfig()
  if (!config.autoUpdateEnabled) {
    status.message = 'Auto-update disabled in Settings'
    return
  }

  if (config.updateFeedUrl.trim()) {
    autoUpdater.setFeedURL({ provider: 'generic', url: config.updateFeedUrl.replace(/\/$/, '') })
  }

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => {
    status = { ...status, checking: true, error: undefined, message: 'Checking for updates…' }
    broadcast()
  })

  autoUpdater.on('update-available', (info) => {
    status = {
      ...status,
      checking: false,
      available: true,
      updateVersion: info.version,
      message: `Update available: v${info.version}`
    }
    broadcast()
  })

  autoUpdater.on('update-not-available', () => {
    status = {
      ...status,
      checking: false,
      available: false,
      downloaded: false,
      message: 'You are on the latest version'
    }
    broadcast()
  })

  autoUpdater.on('error', (err) => {
    status = {
      ...status,
      checking: false,
      error: err.message,
      message: `Update error: ${err.message}`
    }
    broadcast()
  })

  autoUpdater.on('download-progress', (p) => {
    status.message = `Downloading update… ${Math.round(p.percent)}%`
    broadcast()
  })

  autoUpdater.on('update-downloaded', (info) => {
    status = {
      ...status,
      downloaded: true,
      updateVersion: info.version,
      message: `Update v${info.version} ready — restart to install`
    }
    broadcast()
  })

  setTimeout(() => void checkForUpdates(), 15_000)
  setInterval(() => void checkForUpdates(), 4 * 60 * 60 * 1000)
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!app.isPackaged || !getConfig().autoUpdateEnabled) return getUpdateStatus()
  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    status.error = err instanceof Error ? err.message : String(err)
  }
  return getUpdateStatus()
}

export async function downloadUpdate(): Promise<UpdateStatus> {
  if (!app.isPackaged) return getUpdateStatus()
  await autoUpdater.downloadUpdate()
  return getUpdateStatus()
}

export function installUpdate(): void {
  if (!app.isPackaged) return
  autoUpdater.quitAndInstall()
}

export function restartAutoUpdater(): void {
  initAutoUpdater()
}
