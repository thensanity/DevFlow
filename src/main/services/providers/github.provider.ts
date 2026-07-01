import axios, { AxiosInstance } from 'axios'
import _sodium from 'libsodium-wrappers'
import { AppConfig, GitRemoteInfo, SecretWireResult } from '@shared/types'

export class GitHubProvider {
  private client: AxiosInstance
  private config: AppConfig

  constructor(config: AppConfig) {
    this.config = config
    this.client = axios.create({
      baseURL: 'https://api.github.com',
      headers: {
        Authorization: `Bearer ${config.githubToken}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      },
      timeout: 30000
    })
  }

  async testConnection(remote: GitRemoteInfo): Promise<boolean> {
    await this.client.get(`/repos/${remote.owner}/${remote.repo}`)
    return true
  }

  async wireCursorSecret(remote: GitRemoteInfo): Promise<SecretWireResult> {
    if (!this.config.githubToken) {
      return {
        provider: 'github',
        secretName: 'CURSOR_API_KEY',
        success: false,
        message: 'GitHub token not configured in Settings'
      }
    }
    if (!this.config.cursorApiKey) {
      return {
        provider: 'github',
        secretName: 'CURSOR_API_KEY',
        success: false,
        message: 'Cursor API key not configured'
      }
    }

    try {
      await _sodium.ready
      const { data: keyData } = await this.client.get(
        `/repos/${remote.owner}/${remote.repo}/actions/secrets/public-key`
      )

      const messageBytes = Buffer.from(this.config.cursorApiKey)
      const keyBytes = Buffer.from(keyData.key, 'base64')
      const encryptedBytes = _sodium.crypto_box_seal(messageBytes, keyBytes)
      const encrypted = Buffer.from(encryptedBytes).toString('base64')

      await this.client.put(`/repos/${remote.owner}/${remote.repo}/actions/secrets/CURSOR_API_KEY`, {
        encrypted_value: encrypted,
        key_id: keyData.key_id
      })

      return {
        provider: 'github',
        secretName: 'CURSOR_API_KEY',
        success: true,
        message: `CURSOR_API_KEY wired to ${remote.owner}/${remote.repo} via GitHub Actions secrets`
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        provider: 'github',
        secretName: 'CURSOR_API_KEY',
        success: false,
        message: `GitHub secret wiring failed: ${msg}`
      }
    }
  }
}
