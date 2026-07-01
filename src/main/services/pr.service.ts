import axios from 'axios'
import { AppConfig, GitRemoteInfo } from '@shared/types'

export class PullRequestService {
  private config: AppConfig

  constructor(config: AppConfig) {
    this.config = config
  }

  async createPullRequest(
    remote: GitRemoteInfo,
    branchName: string,
    issueKey: string,
    summary: string,
    description: string
  ): Promise<string> {
    const provider = remote.provider
    const title = `${issueKey}: ${summary}`
    const body = `${description}\n\n---\n*Created by DevFlow Agent*`

    switch (provider) {
      case 'gitlab':
        return this.createGitLabMr(remote, branchName, title, body)
      case 'bitbucket':
        return this.createBitbucketPr(remote, branchName, title, body)
      default:
        return this.createGitHubPr(remote, branchName, title, body)
    }
  }

  private async createGitHubPr(
    remote: GitRemoteInfo,
    branch: string,
    title: string,
    body: string
  ): Promise<string> {
    const { data } = await axios.post(
      `https://api.github.com/repos/${remote.owner}/${remote.repo}/pulls`,
      {
        title,
        body,
        head: branch,
        base: this.config.gitDefaultBranch
      },
      {
        headers: {
          Authorization: `Bearer ${this.config.githubToken}`,
          Accept: 'application/vnd.github+json'
        }
      }
    )
    return data.html_url as string
  }

  private async createGitLabMr(
    remote: GitRemoteInfo,
    branch: string,
    title: string,
    description: string
  ): Promise<string> {
    const base = this.config.gitlabBaseUrl.replace(/\/$/, '')
    const project = encodeURIComponent(`${remote.owner}/${remote.repo}`)
    const { data } = await axios.post(
      `${base}/api/v4/projects/${project}/merge_requests`,
      {
        title,
        description,
        source_branch: branch,
        target_branch: this.config.gitDefaultBranch
      },
      { headers: { 'PRIVATE-TOKEN': this.config.gitlabToken } }
    )
    return data.web_url as string
  }

  private async createBitbucketPr(
    remote: GitRemoteInfo,
    branch: string,
    title: string,
    description: string
  ): Promise<string> {
    const repoPath = `${remote.owner}/${remote.repo}`
    const { data } = await axios.post(
      `https://api.bitbucket.org/2.0/repositories/${repoPath}/pullrequests`,
      {
        title,
        description,
        source: { branch: { name: branch } },
        destination: { branch: { name: this.config.gitDefaultBranch } }
      },
      {
        auth: {
          username: this.config.bitbucketUsername,
          password: this.config.bitbucketAppPassword
        }
      }
    )
    return data.links.html.href as string
  }
}
