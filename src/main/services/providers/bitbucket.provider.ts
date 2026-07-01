import axios, { AxiosInstance } from 'axios'
import { AppConfig, GitRemoteInfo, SecretWireResult } from '@shared/types'

export class BitbucketProvider {
  private client: AxiosInstance
  private config: AppConfig

  constructor(config: AppConfig) {
    this.config = config
    this.client = axios.create({
      baseURL: 'https://api.bitbucket.org/2.0',
      auth: {
        username: config.bitbucketUsername,
        password: config.bitbucketAppPassword
      },
      timeout: 30000
    })
  }

  async testConnection(remote: GitRemoteInfo): Promise<boolean> {
    await this.client.get(`/repositories/${remote.owner}/${remote.repo}`)
    return true
  }

  async wireCursorSecret(remote: GitRemoteInfo): Promise<SecretWireResult> {
    if (!this.config.bitbucketUsername || !this.config.bitbucketAppPassword) {
      return {
        provider: 'bitbucket',
        secretName: 'CURSOR_API_KEY',
        success: false,
        message: 'Bitbucket username/app password not configured in Settings'
      }
    }
    if (!this.config.cursorApiKey) {
      return {
        provider: 'bitbucket',
        secretName: 'CURSOR_API_KEY',
        success: false,
        message: 'Cursor API key not configured'
      }
    }

    try {
      const repoPath = `${remote.owner}/${remote.repo}`
      const { data: existing } = await this.client.get(
        `/repositories/${repoPath}/pipelines_config/variables/`
      )
      const found = existing.values?.find(
        (v: { key: string }) => v.key === 'CURSOR_API_KEY'
      )

      if (found) {
        await this.client.put(
          `/repositories/${repoPath}/pipelines_config/variables/${found.uuid}`,
          {
            key: 'CURSOR_API_KEY',
            value: this.config.cursorApiKey,
            secured: true
          }
        )
      } else {
        await this.client.post(`/repositories/${repoPath}/pipelines_config/variables/`, {
          key: 'CURSOR_API_KEY',
          value: this.config.cursorApiKey,
          secured: true
        })
      }

      return {
        provider: 'bitbucket',
        secretName: 'CURSOR_API_KEY',
        success: true,
        message: `CURSOR_API_KEY wired to Bitbucket repo ${repoPath}`
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        provider: 'bitbucket',
        secretName: 'CURSOR_API_KEY',
        success: false,
        message: `Bitbucket variable wiring failed: ${msg}`
      }
    }
  }
}
