import { describe, expect, it } from 'vitest'
import { pipelineLock, isCloudWorkerMode } from '../pipeline-lock.service.js'

describe('pipelineLock', () => {
  it('prevents double acquire', () => {
    const r1 = pipelineLock.tryAcquire('test-a')
    expect(r1).not.toBeNull()
    const r2 = pipelineLock.tryAcquire('test-b')
    expect(r2).toBeNull()
    r1!()
    const r3 = pipelineLock.tryAcquire('test-c')
    expect(r3).not.toBeNull()
    r3!()
  })
})

describe('isCloudWorkerMode', () => {
  it('true when backend and worker enabled', () => {
    expect(isCloudWorkerMode({ backendEnabled: true, backendWorkerEnabled: true })).toBe(true)
  })

  it('false when only backend enabled', () => {
    expect(isCloudWorkerMode({ backendEnabled: true, backendWorkerEnabled: false })).toBe(false)
  })
})
