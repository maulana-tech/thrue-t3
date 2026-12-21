/**
 * ai-guard on T3N (scope B): the text goes encrypted to the enclave, which redacts it, asks the model and restores the
 * answer. The other files in this package are the ELISE reference and are not part of this path.
 */
import type { Count } from '@thrue/t3n/audit'
import { type Call, newRequestId } from '@thrue/t3n/call'

export type Preset = 'invoice' | 'payroll' | 'code-review'

export type AskInput = {
  instruction: string
  input: string
  /** Default: payroll, the strictest. */
  preset?: Preset
  /** Names and other values to redact besides the ones that are detected. */
  redactTerms?: string[]
  /** Send the same id when retrying, so both attempts can be matched in the audit trail. */
  requestId?: string
}

export type FailureCode =
  | 'not_configured'
  | 'egress_not_granted'
  | 'provider_unreachable'
  | 'provider_auth'
  | 'provider_busy'
  | 'provider_error'
  | 'too_many_values'
  | 'redaction_failed'

type Common = { redactions: Count[]; audit_ref: string; rules_version: string }

export type AskResult =
  | (Common & { status: 'ok'; answer: string; truncated: boolean; unresolved_placeholders: number; withheld_placeholders: number })
  | (Common & { status: 'failed'; code: FailureCode })

export function ask(call: Call, { requestId = newRequestId(), redactTerms = [], ...input }: AskInput): Promise<AskResult> {
  return call('safe-llm-call', { request_id: requestId, redact_terms: redactTerms, ...input })
}
