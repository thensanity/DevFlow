import { config } from './config.js'

export type AuthRole = 'admin' | 'worker'

export interface RequestContext {
  tenantId: string
  role: AuthRole
  authMethod: 'jwt' | 'api_key' | 'webhook'
}

let currentContext: RequestContext | null = null

export function setRequestContext(ctx: RequestContext): void {
  currentContext = ctx
}

export function clearRequestContext(): void {
  currentContext = null
}

export function getContext(): RequestContext {
  return (
    currentContext ?? {
      tenantId: config.defaultTenantId,
      role: 'admin',
      authMethod: 'api_key'
    }
  )
}

export function getTenantId(): string {
  return getContext().tenantId
}

export async function withContext<T>(ctx: RequestContext, fn: () => Promise<T>): Promise<T> {
  const prev = currentContext
  currentContext = ctx
  try {
    return await fn()
  } finally {
    currentContext = prev
  }
}
