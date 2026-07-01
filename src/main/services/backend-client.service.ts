import axios, { AxiosInstance, AxiosRequestConfig } from 'axios'
import { hostname } from 'os'
import {
  AppConfig,
  BackendAuditEntry,
  BackendConnectionStatus,
  BackendJob,
  BackendServerEvent,
  BackendStats
} from '@shared/types'
import { app } from 'electron'

export class BackendClient {
  private client: AxiosInstance | null = null
  private config: AppConfig
  private jwtToken: string | null = null
  private jwtExpiresAt = 0
  private role: 'admin' | 'worker'

  constructor(config: AppConfig, role: 'admin' | 'worker' = 'admin') {
    this.config = config
    this.role = role
    if (config.backendEnabled && config.backendUrl && config.backendApiKey) {
      this.client = axios.create({
        baseURL: config.backendUrl.replace(/\/$/, ''),
        headers: { 'Content-Type': 'application/json' },
        timeout: 15000,
        validateStatus: (s) => s < 500
      })
    }
  }

  isConfigured(): boolean {
    return !!(this.config.backendEnabled && this.client)
  }

  getTenantId(): string {
    return this.config.backendTenantId?.trim() || 'default'
  }

  getMachineId(): string {
    if (this.config.backendMachineId) return this.config.backendMachineId
    return `${hostname()}-${app.getVersion()}`
  }

  private async authHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      'X-DevFlow-Tenant': this.getTenantId()
    }
    if (this.config.backendUseJwt) {
      await this.ensureJwt()
      if (this.jwtToken) headers.Authorization = `Bearer ${this.jwtToken}`
    } else {
      headers.Authorization = `Bearer ${this.config.backendApiKey}`
    }
    return headers
  }

  private async ensureJwt(): Promise<void> {
    if (!this.client) return
    if (this.jwtToken && Date.now() < this.jwtExpiresAt - 60_000) return
    const res = await this.client.post<{ token: string; expiresIn: string }>(
      '/api/auth/token',
      {
        apiKey: this.config.backendApiKey,
        tenantId: this.getTenantId(),
        role: this.role
      },
      { validateStatus: (s) => s < 500 }
    )
    if (res.status !== 200 || !res.data.token) {
      throw new Error('Failed to obtain JWT from backend')
    }
    this.jwtToken = res.data.token
    const hours = res.data.expiresIn.includes('h') ? parseInt(res.data.expiresIn, 10) : 24
    this.jwtExpiresAt = Date.now() + hours * 3600_000
  }

  private async request<T>(cfg: AxiosRequestConfig): Promise<T> {
    if (!this.client) throw new Error('Backend not configured')
    const headers = await this.authHeaders()
    const res = await this.client.request<T>({
      ...cfg,
      headers: { ...headers, ...(cfg.headers as Record<string, string>) }
    })
    if (res.status === 401) throw new Error('Backend authentication failed')
    return res.data
  }

  async testConnection(): Promise<BackendConnectionStatus> {
    if (!this.client) {
      return {
        connected: false,
        url: this.config.backendUrl,
        workerRegistered: false,
        error: 'Backend not configured'
      }
    }
    try {
      const health = await axios.get(`${this.config.backendUrl.replace(/\/$/, '')}/health`, {
        timeout: 5000
      })
      if (health.status !== 200) {
        return {
          connected: false,
          url: this.config.backendUrl,
          workerRegistered: false,
          error: `Health check failed: ${health.status}`
        }
      }
      const stats = await this.request<BackendStats>({ method: 'GET', url: '/api/stats' })
      return {
        connected: true,
        url: this.config.backendUrl,
        workerRegistered: false,
        tenantId: this.getTenantId(),
        stats
      }
    } catch (err) {
      return {
        connected: false,
        url: this.config.backendUrl,
        workerRegistered: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  }

  async registerWorker(): Promise<void> {
    const tags = this.config.backendWorkerTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
    await this.request({
      method: 'POST',
      url: '/api/worker/register',
      data: {
        machineId: this.getMachineId(),
        hostname: hostname(),
        version: app.getVersion(),
        tags,
        repoPath: this.config.repoPath || undefined
      }
    })
  }

  async heartbeat(busy: boolean): Promise<void> {
    await this.request({
      method: 'POST',
      url: '/api/worker/heartbeat',
      data: { machineId: this.getMachineId(), busy }
    })
  }

  async pollNextJob(): Promise<BackendJob | null> {
    if (!this.client) return null
    const headers = await this.authHeaders()
    const res = await this.client.get<BackendJob>('/api/worker/jobs/next', {
      params: { machineId: this.getMachineId() },
      headers,
      validateStatus: (s) => s === 204 || s < 500
    })
    if (res.status === 204 || !res.data?.id) return null
    return res.data
  }

  async reportProgress(
    jobId: string,
    stage: string,
    message: string,
    success: boolean
  ): Promise<void> {
    await this.request({
      method: 'POST',
      url: `/api/worker/jobs/${jobId}/progress`,
      data: { stage, message, success, timestamp: new Date().toISOString() }
    })
  }

  async completeJob(
    jobId: string,
    result: {
      success: boolean
      branchName?: string
      commitHash?: string
      pullRequestUrl?: string
      error?: string
      durationMs?: number
      dryRun?: boolean
    }
  ): Promise<void> {
    await this.request({ method: 'POST', url: `/api/worker/jobs/${jobId}/complete`, data: result })
  }

  async triggerJob(issueKey: string, options?: { preferLocal?: boolean; tags?: string[] }): Promise<BackendJob> {
    const preferLocal = options?.preferLocal ?? this.config.backendPreferLocalJobs
    const tags =
      options?.tags ??
      this.config.backendWorkerTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    return this.request({
      method: 'POST',
      url: '/api/jobs/trigger',
      data: {
        issueKey,
        source: 'manual',
        preferredWorkerId: preferLocal ? this.getMachineId() : undefined,
        affinityTags: tags.length ? tags : undefined
      }
    })
  }

  async listJobs(limit = 20): Promise<BackendJob[]> {
    const data = await this.request<{ jobs: BackendJob[] }>({
      method: 'GET',
      url: '/api/jobs',
      params: { limit }
    })
    return data.jobs ?? []
  }

  async getStats(): Promise<BackendStats | null> {
    if (!this.client) return null
    try {
      return await this.request<BackendStats>({ method: 'GET', url: '/api/stats' })
    } catch {
      return null
    }
  }

  async retryJob(jobId: string): Promise<BackendJob> {
    return this.request({ method: 'POST', url: `/api/jobs/${jobId}/retry` })
  }

  async cancelJob(jobId: string): Promise<BackendJob> {
    return this.request({ method: 'POST', url: `/api/jobs/${jobId}/cancel` })
  }

  async releaseStuckJobs(): Promise<{ released: number }> {
    return this.request({ method: 'POST', url: '/api/admin/release-stuck' })
  }

  async cleanupJobs(): Promise<{ removed: number }> {
    return this.request({ method: 'POST', url: '/api/admin/cleanup' })
  }

  async getAuditLog(limit = 50): Promise<BackendAuditEntry[]> {
    const data = await this.request<{ entries: BackendAuditEntry[] }>({
      method: 'GET',
      url: '/api/admin/audit',
      params: { limit }
    })
    return data.entries ?? []
  }

  async subscribeEvents(onEvent: (event: BackendServerEvent) => void): Promise<() => void> {
    if (!this.client) throw new Error('Backend not configured')
    let aborted = false
    let controller: AbortController | null = null

    const connect = async (): Promise<void> => {
      let attempt = 0
      while (!aborted) {
        try {
          const headers = await this.authHeaders()
          controller = new AbortController()
          const url = `${this.config.backendUrl.replace(/\/$/, '')}/api/events/stream`
          const res = await fetch(url, { headers, signal: controller.signal })
          if (!res.ok || !res.body) throw new Error(`SSE failed: ${res.status}`)
          attempt = 0
          const reader = res.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''
          while (!aborted) {
            const { done, value } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            const parts = buffer.split('\n\n')
            buffer = parts.pop() ?? ''
            for (const part of parts) {
              const line = part.split('\n').find((l) => l.startsWith('data: '))
              if (!line) continue
              try {
                onEvent(JSON.parse(line.slice(6)) as BackendServerEvent)
              } catch {
                // ignore
              }
            }
          }
        } catch {
          if (aborted) break
        }
        if (aborted) break
        attempt++
        const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5))
        await new Promise((r) => setTimeout(r, delay))
      }
    }

    void connect()
    return () => {
      aborted = true
      controller?.abort()
    }
  }
}
