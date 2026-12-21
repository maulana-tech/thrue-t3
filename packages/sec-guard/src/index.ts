/** sec-guard (scope C): checks code for leaked secrets, personal data and risky finance patterns inside the enclave. */
import { type Call, newRequestId } from '@thrue/t3n/call'

export type ScanMode = 'secrets' | 'pii' | 'finance' | 'all'

export type Finding = {
  line: number
  type: string
  severity: 'critical' | 'high' | 'medium'
  message: string
  /** The source line without detected values and without any string or comment text. */
  redactedExcerpt: string
}

/** An empty list means none of the known patterns were found, not that the code is safe. */
export type ScanResult = { findings: Finding[]; truncated: boolean; scanned_rules_version: string; audit_ref: string }

export type ScanOptions = {
  mode?: ScanMode
  /** Names and other values to report and hide. Names outside strings and comments are only found this way. */
  redactTerms?: string[]
  requestId?: string
}

export function scan(call: Call, code: string, { mode = 'all', redactTerms = [], requestId = newRequestId() }: ScanOptions = {}) {
  return call<ScanResult>('scan', { request_id: requestId, code, mode, redact_terms: redactTerms })
}
