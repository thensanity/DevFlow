import { BrowserWindow } from 'electron'
import { ApprovalRequest } from '@shared/types'

type ApprovalResolver = (approved: boolean) => void

export interface ApprovalOptions {
  headless?: boolean
  timeoutMinutes?: number
  autoApproveOnTimeout?: boolean
}

let pending: ApprovalRequest | null = null
let resolver: ApprovalResolver | null = null

export function requestApproval(
  request: ApprovalRequest,
  options: ApprovalOptions = {}
): Promise<boolean> {
  if (pending) {
    return Promise.reject(new Error('Another approval is already pending'))
  }

  const { headless, timeoutMinutes = 30, autoApproveOnTimeout = false } = options

  if (headless) {
    return new Promise<boolean>((resolve) => {
      pending = request
      const timeoutMs = Math.max(timeoutMinutes, 1) * 60_000
      const timer = setTimeout(() => {
        pending = null
        resolver = null
        resolve(autoApproveOnTimeout)
      }, timeoutMs)
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('approval:requested', request)
      }
      resolver = (approved: boolean) => {
        clearTimeout(timer)
        pending = null
        resolver = null
        resolve(approved)
      }
    })
  }

  pending = request
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('approval:requested', request)
    win.show()
    win.focus()
  }
  return new Promise((resolve) => {
    resolver = resolve
  })
}

export function resolveApproval(approved: boolean): void {
  if (resolver) {
    resolver(approved)
    resolver = null
    pending = null
  }
}

export function getPendingApproval(): ApprovalRequest | null {
  return pending
}

export function cancelApproval(): void {
  resolveApproval(false)
}
