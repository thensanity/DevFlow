import { describe, expect, it } from 'vitest'
import { validateConfig, resolveTenantApiKey } from '../config.js'

describe('config', () => {
  it('validateConfig returns warnings array', () => {
    const warnings = validateConfig()
    expect(Array.isArray(warnings)).toBe(true)
  })

  it('resolveTenantApiKey returns default key for default tenant', () => {
    const key = resolveTenantApiKey('default')
    expect(typeof key).toBe('string')
    expect(key!.length).toBeGreaterThan(0)
  })
})
