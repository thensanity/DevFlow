import { ReviewFinding, ReviewResult } from '@shared/types'

export class ReviewService {
  parseReviewOutput(rawOutput: string): ReviewResult {
    const verdictMatch = rawOutput.match(/VERDICT:\s*(APPROVED|CHANGES_REQUESTED)/i)
    const summaryMatch = rawOutput.match(/SUMMARY:\s*([\s\S]*?)(?=FINDINGS:|$)/i)
    const findingsSection = rawOutput.split(/FINDINGS:/i)[1] ?? ''

    const findings: ReviewFinding[] = []
    const findingRegex = /-\s*\[(CRITICAL|WARNING|INFO)\]\s*(.+?)(?:\s*\(file:\s*(.+?)\))?$/gim
    let match
    while ((match = findingRegex.exec(findingsSection)) !== null) {
      findings.push({
        severity: match[1].toLowerCase() as ReviewFinding['severity'],
        message: match[2].trim(),
        file: match[3]?.trim()
      })
    }

    const approved =
      verdictMatch?.[1]?.toUpperCase() === 'APPROVED' &&
      !findings.some((f) => f.severity === 'critical')

    return {
      approved,
      summary: summaryMatch?.[1]?.trim() ?? 'Review completed.',
      findings,
      rawOutput
    }
  }

  formatReviewComment(review: ReviewResult, branchName: string, commitHash?: string): string {
    const lines = [
      'DevFlow Agent — automated implementation & review',
      '',
      `Branch: ${branchName}`,
      commitHash ? `Commit: ${commitHash}` : '',
      `Verdict: ${review.approved ? 'APPROVED' : 'CHANGES REQUESTED'}`,
      '',
      review.summary
    ].filter(Boolean)

    if (review.findings.length > 0) {
      lines.push('', 'Findings:')
      for (const f of review.findings) {
        lines.push(`- [${f.severity.toUpperCase()}] ${f.message}${f.file ? ` (${f.file})` : ''}`)
      }
    }

    return lines.join('\n')
  }
}
