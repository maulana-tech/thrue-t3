import type { OwnProvider } from '@thrue/ai-guard/gateway'

/** The user's own provider. Without a key it is chosen but not connected, for example after a reload. */
export type ModelChoice = Omit<OwnProvider, 'apiKey'> & { apiKey?: string }

const slot = (did: string) => `tt-model:${did}`

export function loadModel(did: string): ModelChoice | null {
  try {
    const { baseUrl, model } = JSON.parse(localStorage.getItem(slot(did)) ?? 'null') ?? {}
    return typeof baseUrl === 'string' && typeof model === 'string' ? { baseUrl, model } : null
  } catch {
    return null
  }
}

/** Remembers where to ask, never the key. */
export function saveModel(did: string, choice: ModelChoice | null) {
  if (choice) localStorage.setItem(slot(did), JSON.stringify({ baseUrl: choice.baseUrl, model: choice.model }))
  else localStorage.removeItem(slot(did))
}
