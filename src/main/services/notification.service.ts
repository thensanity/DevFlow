import axios from 'axios'
import { AppConfig, PipelineRunResult } from '@shared/types'

export class NotificationService {
  private config: AppConfig

  constructor(config: AppConfig) {
    this.config = config
  }

  async notifyPipelineResult(result: PipelineRunResult): Promise<void> {
    if (result.success && !this.config.notifyOnSuccess) return
    if (!result.success && !this.config.notifyOnFailure) return

    const title = result.success
      ? `Pipeline succeeded: ${result.issueKey}`
      : `Pipeline failed: ${result.issueKey}`
    const body = result.success
      ? `${result.branchName}${result.pullRequestUrl ? ` · PR created` : ''}`
      : result.error ?? 'Unknown error'

    await Promise.all([
      this.sendSlack(title, body, result),
      this.sendDiscord(title, body, result)
    ])
  }

  private async sendSlack(title: string, body: string, result: PipelineRunResult): Promise<void> {
    if (!this.config.slackWebhookUrl) return
    await axios.post(this.config.slackWebhookUrl, {
      text: `*${title}*\n${body}`,
      blocks: [
        {
          type: 'section',
          text: { type: 'mrkdwn', text: `*${title}*\n${body}` }
        },
        ...(result.pullRequestUrl
          ? [{ type: 'section', text: { type: 'mrkdwn', text: `<${result.pullRequestUrl}|View PR>` } }]
          : [])
      ]
    })
  }

  private async sendDiscord(title: string, body: string, result: PipelineRunResult): Promise<void> {
    if (!this.config.discordWebhookUrl) return
    await axios.post(this.config.discordWebhookUrl, {
      embeds: [
        {
          title,
          description: body,
          color: result.success ? 0x22c55e : 0xef4444,
          url: result.pullRequestUrl
        }
      ]
    })
  }
}
