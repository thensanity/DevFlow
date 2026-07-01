import simpleGit, { SimpleGit } from 'simple-git'
import { existsSync } from 'fs'
import { join } from 'path'
import { AppConfig, GitProvider, GitRemoteInfo, GitStatus, formatBranchName } from '@shared/types'
import { withRetry } from '@main/utils/retry'

export function parseRemoteUrl(url: string): GitRemoteInfo | null {
  const cleaned = url.trim().replace(/\.git$/, '')

  // git@host:owner/repo or git@host:group/subgroup/repo (GitLab)
  let match = cleaned.match(/^git@([^:]+):(.+)$/i)
  if (match) {
    const parts = match[2].split('/')
    const repo = parts.pop()!
    const owner = parts.join('/') || repo
    return remoteFromHost(match[1], owner, repo, url)
  }

  // https://github.com/owner/repo or https://bitbucket.org/workspace/repo
  match = cleaned.match(/^https?:\/\/([^/]+)\/([^/]+)\/([^/]+)$/i)
  if (match) {
    return remoteFromHost(match[1], match[2], match[3], url)
  }

  // https://gitlab.com/group/subgroup/repo
  match = cleaned.match(/^https?:\/\/([^/]+)\/(.+)\/([^/]+)$/i)
  if (match && /gitlab/i.test(match[1])) {
    return remoteFromHost(match[1], match[2], match[3], url)
  }

  return null
}

function remoteFromHost(host: string, owner: string, repo: string, remoteUrl: string): GitRemoteInfo {
  const hostLower = host.toLowerCase()
  let provider: GitRemoteInfo['provider'] = 'github'
  if (hostLower.includes('gitlab')) provider = 'gitlab'
  else if (hostLower.includes('bitbucket')) provider = 'bitbucket'
  else if (hostLower.includes('github')) provider = 'github'

  return { provider, owner, repo, remoteUrl, host }
}

export class GitService {
  private git: SimpleGit
  private config: AppConfig

  constructor(config: AppConfig) {
    this.config = config
    if (!existsSync(config.repoPath)) {
      throw new Error(`Repository path does not exist: ${config.repoPath}`)
    }
    this.git = simpleGit(config.repoPath)
  }

  async getRemoteInfo(): Promise<GitRemoteInfo | null> {
    try {
      const remotes = await this.git.getRemotes(true)
      const remote = remotes.find((r) => r.name === this.config.gitRemote)
      if (!remote?.refs?.fetch) return null
      return parseRemoteUrl(remote.refs.fetch)
    } catch {
      return null
    }
  }

  async resolveProvider(): Promise<Exclude<GitProvider, 'auto'>> {
    if (this.config.gitProvider !== 'auto') {
      return this.config.gitProvider
    }
    const remote = await this.getRemoteInfo()
    return remote?.provider ?? 'github'
  }

  async getStatus(): Promise<GitStatus> {
    const status = await this.git.status()
    const branch = status.current ?? this.config.gitDefaultBranch
    let ahead = 0
    let behind = 0
    try {
      const summary = await this.git.raw([
        'rev-list',
        '--left-right',
        '--count',
        `${this.config.gitRemote}/${branch}...HEAD`
      ])
      const [b, a] = summary.trim().split('\t').map(Number)
      behind = b || 0
      ahead = a || 0
    } catch {
      // remote branch may not exist yet
    }
    const remotes = (await this.git.getRemotes(true)).map((r) => r.name)
    const remoteInfo = await this.getRemoteInfo()
    const provider = await this.resolveProvider()

    return {
      branch,
      isClean: status.isClean(),
      ahead,
      behind,
      remotes,
      provider,
      remoteUrl: remoteInfo?.remoteUrl,
      owner: remoteInfo?.owner,
      repo: remoteInfo?.repo
    }
  }

  async fetch(): Promise<void> {
    await this.git.fetch(this.config.gitRemote)
  }

  async checkoutBranch(branchName: string, fromBase?: string): Promise<void> {
    const base = fromBase ?? this.config.gitDefaultBranch
    const branches = await this.git.branchLocal()
    if (branches.all.includes(branchName)) {
      await this.git.checkout(branchName)
    } else {
      await this.git.checkoutBranch(branchName, base)
    }
  }

  async commitAll(message: string): Promise<string> {
    await this.git.add('.')
    const result = await this.git.commit(message)
    return result.commit
  }

  async push(branchName: string, setUpstream = true): Promise<void> {
    await withRetry(
      async () => {
        if (setUpstream) {
          await this.git.push(this.config.gitRemote, branchName, ['--set-upstream'])
        } else {
          await this.git.push(this.config.gitRemote, branchName)
        }
      },
      { attempts: this.config.apiRetryAttempts, label: 'Git push' }
    )
  }

  async branchExists(branchName: string): Promise<boolean> {
    const branches = await this.git.branchLocal()
    return branches.all.includes(branchName)
  }

  async rollbackToBase(branchName: string): Promise<void> {
    const base = this.config.gitDefaultBranch
    try {
      await this.git.checkout(base)
      if (await this.branchExists(branchName)) {
        await this.git.deleteLocalBranch(branchName, true)
      }
    } catch {
      // best-effort rollback
    }
  }

  async stashDirtyWork(): Promise<boolean> {
    const status = await this.git.status()
    if (status.isClean()) return false
    await this.git.stash(['push', '-m', 'devflow-agent-auto-stash'])
    return true
  }

  async popStash(): Promise<boolean> {
    try {
      const list = await this.git.stashList()
      const top = list.all.find((s) => s.message?.includes('devflow-agent-auto-stash'))
      if (!top) return false
      await this.git.stash(['pop'])
      return true
    } catch {
      return false
    }
  }

  branchNameForIssue(issueKey: string, summary: string): string {
    return formatBranchName(this.config.branchNameTemplate, issueKey, summary)
  }

  async getDiffPreview(maxLines = 120): Promise<string> {
    try {
      const diff = await this.git.diff(['HEAD'])
      if (diff.trim()) {
        const lines = diff.split('\n')
        return lines.slice(0, maxLines).join('\n') + (lines.length > maxLines ? '\n… (truncated)' : '')
      }
      const unstaged = await this.git.diff()
      if (unstaged.trim()) {
        const lines = unstaged.split('\n')
        return lines.slice(0, maxLines).join('\n') + (lines.length > maxLines ? '\n… (truncated)' : '')
      }
      const stat = await this.git.diff(['--stat', 'HEAD'])
      return stat.trim() || 'No changes detected'
    } catch {
      return 'Unable to generate diff preview'
    }
  }

  async hasChanges(): Promise<boolean> {
    const status = await this.git.status()
    return !status.isClean()
  }

  workflowPath(provider: Exclude<GitProvider, 'auto'>): string {
    switch (provider) {
      case 'gitlab':
        return join(this.config.repoPath, '.gitlab-ci.yml')
      case 'bitbucket':
        return join(this.config.repoPath, 'bitbucket-pipelines.yml')
      default:
        return join(this.config.repoPath, '.github', 'workflows', 'devflow-agent.yml')
    }
  }

  ciReviewScriptPath(): string {
    return join(this.config.repoPath, 'scripts', 'devflow-ci-review.mjs')
  }
}
