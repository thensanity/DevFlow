export async function withRetry<T>(
  fn: () => Promise<T>,
  options: { attempts?: number; baseDelayMs?: number; label?: string } = {}
): Promise<T> {
  const attempts = options.attempts ?? 3
  const baseDelayMs = options.baseDelayMs ?? 1000
  let lastError: unknown

  for (let i = 0; i < attempts; i++) {
    try {
      return await fn()
    } catch (err) {
      lastError = err
      if (i < attempts - 1) {
        const delay = baseDelayMs * Math.pow(2, i)
        await sleep(delay)
      }
    }
  }

  const label = options.label ? `${options.label}: ` : ''
  throw lastError instanceof Error
    ? new Error(`${label}${lastError.message}`)
    : new Error(`${label}${String(lastError)}`)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function friendlyError(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}
