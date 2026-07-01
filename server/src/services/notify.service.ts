import { config } from '../config.js'
import { Job } from '../types.js'

export async function notifyJobFinished(job: Job): Promise<void> {
  if (job.status === 'completed' && !config.notifyOnJobComplete) return
  if (job.status === 'failed' && !config.notifyOnJobFail) return
  if (job.status !== 'completed' && job.status !== 'failed') return

  const success = job.status === 'completed'
  const title = success ? `Job completed: ${job.issueKey}` : `Job failed: ${job.issueKey}`
  const body =
    job.result?.error ??
    `${job.summary}${job.result?.pullRequestUrl ? ` · ${job.result.pullRequestUrl}` : ''}`

  await Promise.all([
    sendSlack(title, body, success, job.result?.pullRequestUrl),
    sendDiscord(title, body, success, job.result?.pullRequestUrl)
  ])
}

async function sendSlack(
  title: string,
  body: string,
  success: boolean,
  url?: string
): Promise<void> {
  if (!config.slackWebhookUrl) return
  await fetch(config.slackWebhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: `*${title}*\n${body}${url ? `\n<${url}|View PR>` : ''}`,
      icon_emoji: success ? ':white_check_mark:' : ':x:'
    })
  })
}

async function sendDiscord(title: string, body: string, success: boolean, url?: string): Promise<void> {
  if (!config.discordWebhookUrl) return
  await fetch(config.discordWebhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      embeds: [{ title, description: body, color: success ? 0x22c55e : 0xef4444, url }]
    })
  })
}
