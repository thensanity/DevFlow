import { BrowserWindow } from 'electron'
import { BackendClient } from './backend-client.service'
import { BackendServerEvent } from '@shared/types'
import { getConfig } from '../store/config.store'

let unsubscribe: (() => void) | null = null

export function startBackendEventStream(): void {
  stopBackendEventStream()
  const config = getConfig()
  if (!config.backendEnabled) return

  const client = new BackendClient(config)
  if (!client.isConfigured()) return

  void client.subscribeEvents((event: BackendServerEvent) => {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send('backend:event', event)
    }
  }).then((unsub) => {
    unsubscribe = unsub
  })
}

export function stopBackendEventStream(): void {
  unsubscribe?.()
  unsubscribe = null
}

export function restartBackendEventStream(): void {
  startBackendEventStream()
}
