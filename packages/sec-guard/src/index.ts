/** sec-guard (scope C): checks code for leaked secrets, personal data and risky finance patterns inside the enclave. */
import { type Call, newRequestId } from '@thrue/t3n/call'

export type ScanMode = 'secrets' | 'pii' | 'finance' | 'all'

export type Finding = {
  /** The file, when the scan was given several. */
  path?: string
  line: number
  type: string
  severity: 'critical' | 'high' | 'medium'
  message: string
  /** The source line without detected values and without any string or comment text. */
  redactedExcerpt: string
  /** A hash of the path, the type and the redacted line. It holds no value, so a "not a problem" list can be kept. */
  fingerprint: string
}

/** An empty list means none of the known patterns were found, not that the code is safe. */
export type ScanResult = {
  findings: Finding[]
  truncated: boolean
  /** Findings left out because their fingerprint was in `ignore`. */
  ignored: number
  files: number
  scanned_rules_version: string
  audit_ref: string
}

export type ScanOptions = {
  mode?: ScanMode
  /** Names and other values to report and hide. Names outside strings and comments are only found this way. */
  redactTerms?: string[]
  /** Fingerprints of findings marked as not a problem. */
  ignore?: string[]
  requestId?: string
}

export type SourceFile = { path: string; code: string }

/** One piece of code, or up to 100 files; 32 KiB in all. */
export function scan(
  call: Call,
  code: string | SourceFile[],
  { mode = 'all', redactTerms = [], ignore = [], requestId = newRequestId() }: ScanOptions = {},
) {
  const what = typeof code === 'string' ? { code } : { files: code }
  return call<ScanResult>('scan', { request_id: requestId, ...what, mode, redact_terms: redactTerms, ignore })
}
