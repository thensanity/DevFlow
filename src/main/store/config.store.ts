import Store from 'electron-store'
import { AppConfig, DEFAULT_CONFIG } from '@shared/types'
import { loadSecrets, mergeSecrets, saveSecrets, stripSecrets } from './secrets.store'

const store = new Store<{ config: AppConfig }>({
  name: 'devflow-config',
  defaults: { config: DEFAULT_CONFIG }
})

function migrateConfig(raw: Partial<AppConfig>): AppConfig {
  const merged = { ...DEFAULT_CONFIG, ...raw } as AppConfig
  return mergeSecrets(stripSecrets(merged))
}

export function getConfig(): AppConfig {
  return migrateConfig(store.get('config'))
}

export function saveConfig(partial: Partial<AppConfig>): AppConfig {
  const secrets: Partial<AppConfig> = {}
  const plain: Partial<AppConfig> = { ...partial }
  const secretKeys = [
    'cursorApiKey',
    'jiraApiToken',
    'githubToken',
    'gitlabToken',
    'bitbucketAppPassword',
    'backendApiKey',
    'webhookSecret'
  ] as const
  for (const key of secretKeys) {
    if (partial[key] !== undefined) {
      secrets[key] = partial[key]
      delete plain[key]
    }
  }
  if (Object.keys(secrets).length > 0) saveSecrets(secrets)
  const next = migrateConfig({ ...stripSecrets(getConfig()), ...plain })
  store.set('config', stripSecrets(next))
  return next
}

export function isConfigValid(config: AppConfig): { valid: boolean; missing: string[] } {
  const missing: string[] = []
  if (!config.cursorApiKey) missing.push('Cursor API Key')
  if (!config.jiraBaseUrl) missing.push('Jira Base URL')
  if (!config.jiraEmail) missing.push('Jira Email')
  if (!config.jiraApiToken) missing.push('Jira API Token')
  if (!config.jiraProjectKey) missing.push('Jira Project Key')
  if (!config.repoPath) missing.push('Repository Path')
  return { valid: missing.length === 0, missing }
}
