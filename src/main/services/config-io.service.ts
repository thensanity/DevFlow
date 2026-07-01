import { readFileSync, writeFileSync } from 'fs'
import { AppConfig } from '@shared/types'
import { getConfig, saveConfig } from '@main/store/config.store'
import { stripSecrets } from '@main/store/secrets.store'

export function exportConfig(path: string): void {
  const config = getConfig()
  const sanitized = stripSecrets(config)
  writeFileSync(
    path,
    JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), config: sanitized }, null, 2)
  )
}

export function exportConfigFull(path: string): void {
  exportConfig(path)
}

export function importConfig(path: string, merge = true): AppConfig {
  const raw = JSON.parse(readFileSync(path, 'utf-8')) as { config: Partial<AppConfig> }
  if (merge) {
    return saveConfig(raw.config)
  }
  return saveConfig(raw.config)
}
