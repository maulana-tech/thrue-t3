/**
 * ai-guard on T3N (scope B): the text goes encrypted to the enclave, which redacts it, asks the model and restores the
 * answer. The other files in this package are the ELISE reference and are not part of this path.
 */
import type { Count } from '@thrue/t3n/audit'
import { type Call, newRequestId } from '@thrue/t3n/call'

export type Preset = 'invoice' | 'payroll' | 'code-review' | 'general'

/** Any provider with OpenAI's chat format. The key goes to the enclave with each call and is stored nowhere. */
export type OwnProvider = { baseUrl: string; apiKey: string; model: string }

const ENDPOINT = /^https:\/\/((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?)((?:\/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*)$/

/** Accepts what people paste, including the full address of the chat endpoint. Same rules as `host_of` in the contract. */
export function parseEndpoint(text: string): { baseUrl: string; host: string } | null {
  let baseUrl = text
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/, '')
  // scheme and host have no case; the contract and T3N compare them letter by letter
  baseUrl = baseUrl.replace(/^[a-z]+:\/\/[^/]*/i, s => s.toLowerCase())
  const host = baseUrl.length <= 200 ? ENDPOINT.exec(baseUrl)?.[1] : undefined
  return host ? { baseUrl, host } : null
}

export type AskInput = {
  instruction: string
  input: string
  /** Default: payroll, the strictest. */
  preset?: Preset
  /** Names and other values to redact besides the ones that are detected. */
  redactTerms?: string[]
  /** Default: the operator's provider. */
  provider?: OwnProvider
  /** Send the same id when retrying, so both attempts can be matched in the audit trail. */
  requestId?: string
}

export type FailureCode =
  | 'not_configured'
  | 'egress_not_granted'
  | 'provider_unreachable'
  | 'provider_auth'
  | 'provider_no_credit'
  | 'provider_rejected'
  | 'provider_busy'
  | 'provider_error'
  | 'too_many_values'
  | 'redaction_failed'

type Common = { redactions: Count[]; audit_ref: string; rules_version: string }

export type AskResult =
  | (Common & { status: 'ok'; answer: string; truncated: boolean; unresolved_placeholders: number; withheld_placeholders: number })
  | (Common & { status: 'failed'; code: FailureCode })

export function ask(call: Call, { requestId = newRequestId(), redactTerms = [], provider, ...input }: AskInput): Promise<AskResult> {
  return call('safe-llm-call', {
    request_id: requestId,
    redact_terms: redactTerms,
    ...input,
    ...(provider ? { provider: { base_url: provider.baseUrl, api_key: provider.apiKey, model: provider.model } } : {}),
  })
}

export type Turn = { role: 'user' | 'assistant'; content: string }

export type ChatInput = {
  /** Oldest first, ending with the person's new message. At most 40 turns and 32 KiB together. */
  messages: Turn[]
  /** The person's own standing instruction for the conversation. */
  system?: string
  /** Default: general, which hides personal data and secrets and keeps amounts. */
  preset?: Preset
  redactTerms?: string[]
  provider?: OwnProvider
  requestId?: string
}

/** The turns a conversation may send: its latest ones, within the contract's limits, starting with the person's. */
export function lastTurns(messages: readonly Turn[], { turns = 40, bytes = 32 * 1024 } = {}): Turn[] {
  const out: Turn[] = []
  let size = 0
  for (let i = messages.length - 1; i >= 0 && out.length < turns; i--) {
    const m = messages[i]!
    size += new TextEncoder().encode(m.content).length
    if (size > bytes) break
    out.unshift(m)
  }
  while (out.length && out[0]!.role !== 'user') out.shift()
  return out
}

/** A conversation turn through ai-guard. Every turn is redacted with one map, and nothing of it is stored. */
export function chat(
  call: Call,
  { requestId = newRequestId(), redactTerms = [], provider, messages, ...rest }: ChatInput,
): Promise<AskResult> {
  return call('safe-chat', {
    request_id: requestId,
    redact_terms: redactTerms,
    messages: lastTurns(messages),
    ...rest,
    ...(provider ? { provider: { base_url: provider.baseUrl, api_key: provider.apiKey, model: provider.model } } : {}),
  })
}

/** The person's own words to hide. Every ask and chat hides them, also an agent's; only the person reads the list. */
export type SavedTerms = { version: number; updated_at: number; terms: string[] }
export const getTerms = (call: Call) => call<SavedTerms>('terms-get', {})
export const setTerms = (call: Call, baseVersion: number, terms: string[]) =>
  call<SavedTerms>('terms-set', { base_version: baseVersion, terms })
