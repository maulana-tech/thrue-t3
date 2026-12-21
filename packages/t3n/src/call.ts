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
  const marked = MARKER.exec(detail) ?? MARKER.exec(message)
  if (marked) return new GatewayError(marked[1]!, marked[2]!.trim())
  // the node often leaves `reason` out here and only says it in the text
  if (/InsufficientCredit/.test(`${detail} ${message}`))
    return new GatewayError('insufficient_credit', 'This T3N account has too little credit')
  const code = reason.replace(/^contract:/, '')
  // the node's own text can be long and technical, so callers get its code only
  return new GatewayError(code || 'unavailable', code ? `T3N refused the call (${code})` : 'T3N could not be reached or refused the call')
}

export function newRequestId(): string {
  return crypto.randomUUID()
}
