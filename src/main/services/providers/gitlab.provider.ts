import axios, { AxiosInstance } from 'axios'
import { AppConfig, GitRemoteInfo, SecretWireResult } from '@shared/types'

export class GitLabProvider {
  private client: AxiosInstance
  private config: AppConfig

  constructor(config: AppConfig) {
    this.config = config
    const base = config.gitlabBaseUrl.replace(/\/$/, '')
    this.client = axios.create({
      baseURL: `${base}/api/v4`,
      headers: {
        'PRIVATE-TOKEN': config.gitlabToken
      },
      timeout: 30000
    })
  }

  private projectPath(remote: GitRemoteInfo): string {
    return encodeURIComponent(`${remote.owner}/${remote.repo}`)
  }

  async testConnection(remote: GitRemoteInfo): Promise<boolean> {
    await this.client.get(`/projects/${this.projectPath(remote)}`)
    return true
  }

  async wireCursorSecret(remote: GitRemoteInfo): Promise<SecretWireResult> {
    if (!this.config.gitlabToken) {
      return {
        provider: 'gitlab',
        secretName: 'CURSOR_API_KEY',
        success: false,
        message: 'GitLab token not configured in Settings'
      }
    }
    if (!this.config.cursorApiKey) {
      return {
        provider: 'gitlab',
        secretName: 'CURSOR_API_KEY',
        success: false,
        message: 'Cursor API key not configured'
      }
    }

    try {
      const projectId = this.projectPath(remote)
      const key = 'CURSOR_API_KEY'

      try {
        await this.client.put(`/projects/${projectId}/variables/${key}`, {
          value: this.config.cursorApiKey,
          protected: true,
          masked: true
        })
      } catch {
        await this.client.post(`/projects/${projectId}/variables`, {
          key,
          value: this.config.cursorApiKey,
          protected: true,
          masked: true
        })
      }

      return {
        provider: 'gitlab',
        secretName: 'CURSOR_API_KEY',
        success: true,
        message: `CURSOR_API_KEY wired to GitLab project ${remote.owner}/${remote.repo}`
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        provider: 'gitlab',
        secretName: 'CURSOR_API_KEY',
        success: false,
        message: `GitLab variable wiring failed: ${msg}`
      }
    }
  }
}
