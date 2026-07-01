export const CI_REVIEW_SCRIPT = `#!/usr/bin/env node
/**
 * DevFlow Agent CI review script.
 * Runs in GitHub Actions, GitLab CI, or Bitbucket Pipelines with CURSOR_API_KEY set.
 */
import { Agent } from '@cursor/sdk'

const apiKey = process.env.CURSOR_API_KEY
if (!apiKey) {
  console.error('CURSOR_API_KEY is not set — add it as a CI secret/variable')
  process.exit(1)
}

const prTitle = process.env.PR_TITLE || process.env.CI_MERGE_REQUEST_TITLE || ''
const prBody = process.env.PR_BODY || process.env.CI_MERGE_REQUEST_DESCRIPTION || ''
const baseBranch = process.env.BASE_BRANCH || process.env.CI_DEFAULT_BRANCH || 'main'

const prompt = [
  'Perform a CI code review on the changes in this repository.',
  prTitle ? \`Title: \${prTitle}\` : '',
  prBody ? \`Description: \${prBody}\` : '',
  \`Base branch context: \${baseBranch}\`,
  '',
  'Review checklist:',
  '1. Correctness and completeness',
  '2. Security vulnerabilities and secret leaks',
  '3. Error handling and edge cases',
  '4. Test coverage for changed code',
  '5. Style and convention consistency',
  '',
  'Respond in this exact format:',
  'VERDICT: APPROVED or CHANGES_REQUESTED',
  'SUMMARY: one paragraph',
  'FINDINGS:',
  '- [CRITICAL|WARNING|INFO] message',
  '',
  'If any CRITICAL findings exist, use CHANGES_REQUESTED.'
]
  .filter(Boolean)
  .join('\\n')

try {
  const result = await Agent.prompt(prompt, {
    apiKey,
    model: { id: 'composer-2.5' },
    local: { cwd: process.cwd(), settingSources: [] }
  })

  console.log(result.result ?? result.status)

  const output = result.result ?? ''
  const verdict = output.match(/VERDICT:\\s*(APPROVED|CHANGES_REQUESTED)/i)?.[1]?.toUpperCase()
  const hasCritical = /\\[CRITICAL\\]/i.test(output)

  if (result.status === 'error') {
    console.error('Agent run failed')
    process.exit(2)
  }

  if (verdict === 'CHANGES_REQUESTED' || hasCritical) {
    console.error('AI review: CHANGES REQUESTED')
    process.exit(1)
  }

  console.log('AI review: APPROVED')
  process.exit(0)
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(2)
}
`
