import { Agent, CursorAgentError } from '@cursor/sdk'
import { AppConfig, AgentRunResult } from '@shared/types'

export class AgentService {
  private config: AppConfig

  constructor(config: AppConfig) {
    this.config = config
  }

  async generateCodeForTicket(
    issueKey: string,
    summary: string,
    description: string,
    onProgress?: (text: string) => void
  ): Promise<AgentRunResult> {
    const defaultPrompt = [
      `Implement Jira ticket ${issueKey}: ${summary}`,
      '',
      'Requirements:',
      description || '(No description provided — infer from summary.)',
      '',
      'Instructions:',
      '- Make minimal, focused changes that satisfy the ticket.',
      '- Follow existing project conventions and patterns.',
      '- Do not add unrelated refactors or documentation.',
      '- Run or verify tests if the project has them.',
      `- Reference the ticket key ${issueKey} in commit messages.`
    ].join('\n')

    const prompt = this.config.customCodegenPrompt.trim()
      ? this.interpolatePrompt(this.config.customCodegenPrompt, { issueKey, summary, description })
      : defaultPrompt

    return this.runAgent(prompt, onProgress)
  }

  async reviewChanges(
    issueKey: string,
    summary: string,
    onProgress?: (text: string) => void
  ): Promise<AgentRunResult> {
    const defaultPrompt = [
      `Perform a thorough code review for Jira ticket ${issueKey}: ${summary}`,
      '',
      'Review checklist:',
      '1. Correctness — does the change satisfy the ticket?',
      '2. Security — any vulnerabilities or secret leaks?',
      '3. Edge cases — error handling, null checks, race conditions.',
      '4. Style — matches project conventions.',
      '5. Tests — adequate coverage for the change.',
      '',
      'Respond in this exact format:',
      'VERDICT: APPROVED or CHANGES_REQUESTED',
      'SUMMARY: one paragraph overview',
      'FINDINGS:',
      '- [CRITICAL|WARNING|INFO] message (file: path if applicable)',
      '',
      'If CHANGES_REQUESTED, fix any critical issues before finishing.'
    ].join('\n')

    const prompt = this.config.customReviewPrompt.trim()
      ? this.interpolatePrompt(this.config.customReviewPrompt, { issueKey, summary, description: '' })
      : defaultPrompt

    return this.runAgent(prompt, onProgress)
  }

  async createTicketFromSpec(
    spec: string,
    onProgress?: (text: string) => void
  ): Promise<AgentRunResult> {
    const prompt = [
      'Analyze this specification and produce a structured Jira ticket draft.',
      '',
      'Output format (plain text):',
      'SUMMARY: one-line title',
      'DESCRIPTION: detailed requirements, acceptance criteria, and technical notes',
      'TYPE: Task|Bug|Story',
      'PRIORITY: Highest|High|Medium|Low',
      'LABELS: comma-separated labels',
      '',
      'Specification:',
      spec
    ].join('\n')

    return this.runAgent(prompt, onProgress, false)
  }

  private interpolatePrompt(
    template: string,
    vars: { issueKey: string; summary: string; description: string }
  ): string {
    return template
      .replace(/\{issueKey\}/gi, vars.issueKey)
      .replace(/\{summary\}/gi, vars.summary)
      .replace(/\{description\}/gi, vars.description)
  }

  private async runAgent(
    prompt: string,
    onProgress?: (text: string) => void,
    useRepo = true
  ): Promise<AgentRunResult> {
    try {
      await using agent = await Agent.create({
        apiKey: this.config.cursorApiKey,
        model: { id: this.config.agentModel || 'composer-2.5' },
        local: useRepo
          ? { cwd: this.config.repoPath, settingSources: [] }
          : { cwd: process.cwd(), settingSources: [] }
      })

      const run = await agent.send(prompt)
      onProgress?.(`Run started: ${run.id}`)

      for await (const event of run.stream()) {
        if (event.type === 'assistant') {
          for (const block of event.message.content) {
            if (block.type === 'text' && block.text) {
              onProgress?.(block.text)
            }
          }
        }
      }

      const result = await run.wait()
      return {
        status: result.status as AgentRunResult['status'],
        result: result.result,
        runId: run.id,
        agentId: agent.agentId
      }
    } catch (err) {
      if (err instanceof CursorAgentError) {
        throw new Error(`Agent startup failed: ${err.message}`)
      }
      throw err
    }
  }
}
