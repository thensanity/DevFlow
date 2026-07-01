import { safeStorage } from 'electron'
import Store from 'electron-store'
import { AppConfig } from '@shared/types'

const SECRET_FIELDS = [
  'cursorApiKey',
  'jiraApiToken',
  'githubToken',
  'gitlabToken',
  'bitbucketAppPassword',
  'backendApiKey',
  'webhookSecret'
] as const

export type SecretField = (typeof SECRET_FIELDS)[number]

const store = new Store<{ secrets: Record<string, string> }>({
  name: 'devflow-secrets',
  defaults: { secrets: {} },
  encryptionKey: 'devflow-secrets-v1'
})

function canEncrypt(): boolean {
  return safeStorage.isEncryptionAvailable()
}

function encrypt(value: string): string {
  if (!value) return ''
  if (canEncrypt()) return safeStorage.encryptString(value).toString('base64')
  return Buffer.from(value, 'utf-8').toString('base64')
}

function decrypt(encoded: string): string {
  if (!encoded) return ''
  try {
    const buf = Buffer.from(encoded, 'base64')
    if (canEncrypt()) return safeStorage.decryptString(buf)
    return buf.toString('utf-8')
  } catch {
    return ''
  }
}

export function loadSecrets(): Partial<Record<SecretField, string>> {
  const raw = store.get('secrets') ?? {}
  const out: Partial<Record<SecretField, string>> = {}
  for (const key of SECRET_FIELDS) {
    const enc = raw[key]
    if (enc) out[key] = decrypt(enc)
  }
  return out
}

export function saveSecrets(values: Partial<Record<SecretField, string>>): void {
  const current = store.get('secrets') ?? {}
  for (const key of SECRET_FIELDS) {
    if (values[key] !== undefined) {
      current[key] = encrypt(values[key] ?? '')
    }
  }
  store.set('secrets', current)
}

export function stripSecrets(config: AppConfig): AppConfig {
  const copy = { ...config }
  for (const key of SECRET_FIELDS) {
    copy[key] = ''
  }
  return copy
}

export function mergeSecrets(config: AppConfig): AppConfig {
  const secrets = loadSecrets()
  return { ...config, ...secrets }
}

export function secretsStorageAvailable(): boolean {
  return canEncrypt()
}
