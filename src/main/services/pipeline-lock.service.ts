/** Global mutex — only one pipeline may run on the local repo at a time. */
class PipelineLock {
  private locked = false
  private holder = ''
  private waiters: Array<{ resolve: (release: () => void) => void }> = []

  isLocked(): boolean {
    return this.locked
  }

  getHolder(): string {
    return this.holder
  }

  tryAcquire(source: string): (() => void) | null {
    if (this.locked) return null
    this.locked = true
    this.holder = source
    return () => this.release()
  }

  async acquire(source: string): Promise<() => void> {
    const immediate = this.tryAcquire(source)
    if (immediate) return immediate
    return new Promise((resolve) => {
      this.waiters.push({ resolve: (release) => resolve(release) })
    }).then(async () => {
      while (true) {
        const release = this.tryAcquire(source)
        if (release) return release
        await new Promise((r) => setTimeout(r, 250))
      }
    })
  }

  private release(): void {
    this.locked = false
    this.holder = ''
    const next = this.waiters.shift()
    if (next) {
      const release = (): void => this.release()
      next.resolve(release)
    }
  }
}

export const pipelineLock = new PipelineLock()

/** When cloud worker mode is on, skip automatic local pipeline execution. */
export function isCloudWorkerMode(config: {
  backendEnabled: boolean
  backendWorkerEnabled: boolean
}): boolean {
  return config.backendEnabled && config.backendWorkerEnabled
}
