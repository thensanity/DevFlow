import { Tray, Menu, nativeImage, BrowserWindow, Notification, app } from 'electron'
import { join } from 'path'
import { getConfig } from '../store/config.store'
import { TrayStatus } from '@shared/types'

type TrayCallbacks = {
  onShow: () => void
  onRunNext: () => Promise<void>
  onQuit: () => void
  getStatus: () => Promise<TrayStatus>
}

export class TrayService {
  private tray: Tray | null = null
  private callbacks: TrayCallbacks
  private pollBadge = false

  constructor(callbacks: TrayCallbacks) {
    this.callbacks = callbacks
  }

  private createIcon(): Electron.NativeImage {
    const iconPath = join(__dirname, '../../resources/tray-icon.png')
    try {
      return nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
    } catch {
      const size = 16
      const canvas = Buffer.alloc(size * size * 4)
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const i = (y * size + x) * 4
          const cx = x - 8
          const cy = y - 8
          const inCircle = cx * cx + cy * cy <= 49
          canvas[i] = inCircle ? 99 : 0
          canvas[i + 1] = inCircle ? 102 : 0
          canvas[i + 2] = inCircle ? 241 : 0
          canvas[i + 3] = inCircle ? 255 : 0
        }
      }
      return nativeImage.createFromBuffer(canvas, { width: size, height: size })
    }
  }

  init(): void {
    if (this.tray) return
    const icon = this.createIcon()
    this.tray = new Tray(icon)
    this.tray.setToolTip('DevFlow Agent')
    this.refreshMenu()

    this.tray.on('double-click', () => this.callbacks.onShow())
    this.tray.on('click', () => {
      if (process.platform === 'win32') this.callbacks.onShow()
    })
  }

  async refreshMenu(): Promise<void> {
    if (!this.tray) return
    const config = getConfig()
    let status: TrayStatus = { polling: false, pipelineRunning: false, pendingTickets: 0, queueLength: 0 }
    try {
      status = await this.callbacks.getStatus()
    } catch {
      // ignore
    }

    const pollLabel = config.autoRunPipeline
      ? `Polling: every ${config.pollIntervalMinutes}m`
      : 'Polling: off'

    const menu = Menu.buildFromTemplate([
      { label: 'DevFlow Agent', enabled: false },
      { type: 'separator' },
      { label: pollLabel, enabled: false },
      {
        label: status.pipelineRunning ? 'Pipeline: running…' : 'Pipeline: idle',
        enabled: false
      },
      {
        label: `Pending tickets: ${status.pendingTickets}`,
        enabled: false
      },
      { type: 'separator' },
      {
        label: 'Show Window',
        click: () => this.callbacks.onShow()
      },
      {
        label: 'Run Next Ticket',
        enabled: config.autoRunPipeline || true,
        click: () => void this.callbacks.onRunNext()
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => this.callbacks.onQuit()
      }
    ])

    this.tray.setContextMenu(menu)
    this.tray.setToolTip(
      `DevFlow Agent — ${status.pendingTickets} pending · ${status.pipelineRunning ? 'running' : 'idle'}`
    )
  }

  notify(title: string, body: string): void {
    const config = getConfig()
    if (!config.trayNotifications) return
    if (Notification.isSupported()) {
      new Notification({ title, body }).show()
    }
  }

  destroy(): void {
    this.tray?.destroy()
    this.tray = null
  }
}

export function setupMinimizeToTray(window: BrowserWindow, tray: TrayService): void {
  const config = getConfig()
  if (!config.minimizeToTray) return

  window.on('close', (event) => {
    if ((app as typeof app & { isQuitting?: boolean }).isQuitting) return
    event.preventDefault()
    window.hide()
    tray.notify('DevFlow Agent', 'Running in background — polling continues')
  })
}
