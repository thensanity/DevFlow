import { AppConfig, GitProvider, GitRemoteInfo, SecretWireResult } from '@shared/types'
import { GitHubProvider } from './github.provider'
import { GitLabProvider } from './gitlab.provider'
import { BitbucketProvider } from './bitbucket.provider'
import { CI_REVIEW_SCRIPT } from '../../templates/ci-review-script'

export class ProviderRegistry {
  private config: AppConfig

  constructor(config: AppConfig) {
    this.config = config
  }

  getProvider(provider: Exclude<GitProvider, 'auto'>) {
    switch (provider) {
      case 'gitlab':
        return new GitLabProvider(this.config)
      case 'bitbucket':
        return new BitbucketProvider(this.config)
      default:
        return new GitHubProvider(this.config)
    }
  }

  async wireSecret(
    provider: Exclude<GitProvider, 'auto'>,
    remote: GitRemoteInfo
  ): Promise<SecretWireResult> {
    return this.getProvider(provider).wireCursorSecret(remote)
  }

  async testProvider(
    provider: Exclude<GitProvider, 'auto'>,
    remote: GitRemoteInfo
  ): Promise<boolean> {
    return this.getProvider(provider).testConnection(remote)
  }
}

export function loadCiReviewScript(): string {
  return CI_REVIEW_SCRIPT
}
