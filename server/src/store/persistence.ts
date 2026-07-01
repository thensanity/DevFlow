import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { randomUUID } from 'crypto'

export function ensureDataDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
}

export function readJsonFile<T>(path: string, fallback: T): T {
  try {
    if (!existsSync(path)) return fallback
    return JSON.parse(readFileSync(path, 'utf-8')) as T
  } catch {
    return fallback
  }
}

export function writeJsonFile<T>(path: string, data: T): void {
  ensureDataDir(dirname(path))
  writeFileSync(path, JSON.stringify(data, null, 2), 'utf-8')
}

export function dataPath(dir: string, file: string): string {
  return join(dir, file)
}

export function newId(): string {
  return randomUUID()
}
