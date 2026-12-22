import type { GatewayFunction } from './names.ts'

/** Calls one function of the gateway contract as the signed-in user. */
export type Call = <T>(fn: GatewayFunction, input: Record<string, unknown>) => Promise<T>

/** A refusal by the contract (`code` is its own code) or by the node (`code` is the node's reason). */
export class GatewayError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'GatewayError'
    this.code = code
  }
}

const MARKER = /T3N_ERROR\[([a-z0-9_]+)\]:\s*([^\n"]*)/

export function toGatewayError(e: unknown): GatewayError {
  if (e instanceof GatewayError) return e
  const { message = '', detail = '', reason = '' } = (e ?? {}) as { message?: string; detail?: string; reason?: string }
  if ((e as Error | null)?.name === 'AbortError' || (e as Error | null)?.name === 'TimeoutError')
    return new GatewayError('timeout', 'T3N did not answer in time')
  const marked = MARKER.exec(detail) ?? MARKER.exec(message)
  if (marked) return new GatewayError(marked[1]!, marked[2]!.trim())
  // the node often leaves `reason` out here and only says it in the text
  if (/InsufficientCredit/.test(`${detail} ${message}`))
    return new GatewayError('insufficient_credit', 'This T3N account has too little credit')
  const status = (e as { status?: number } | null)?.status
  if (!reason && status === 401) return new GatewayError('unauthorized', 'T3N did not accept this API key')
  if (!reason && status === 403)
    return new GatewayError('forbidden', 'T3N refused the call: the user has not allowed this agent to use this function')
  const code = reason.replace(/^contract:/, '')
  // the node's own text can be long and technical, so callers get its code only
  return new GatewayError(code || 'unavailable', code ? `T3N refused the call (${code})` : 'T3N could not be reached or refused the call')
}

export function newRequestId(): string {
  return crypto.randomUUID()
}

/** Waits before each new try after `rate_limited`. T3N's limits are per tenant and per minute, so all users share them. */
export const RATE_LIMIT_WAITS_MS = [5_000, 20_000, 45_000] as const

export type RetryOptions = { waits?: readonly number[]; sleep?: (ms: number) => Promise<unknown> }

/** Runs `send` again after `rate_limited`: the node refused that call before running it, so sending it again is safe. */
export async function retryRateLimited<T>(
  send: () => Promise<T>,
  { waits = RATE_LIMIT_WAITS_MS, sleep = ms => new Promise(r => setTimeout(r, ms)) }: RetryOptions = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await send()
    } catch (e) {
      const error = toGatewayError(e)
      if (error.code !== 'rate_limited' || attempt >= waits.length) throw error
      await sleep(waits[attempt]!)
    }
  }
}
