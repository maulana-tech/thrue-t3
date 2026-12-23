// `--enclave`: the same rules, run by the gateway contract on T3N. The call is recorded in the owner's history.
import { randomUUID } from 'node:crypto'
import type { Finding, Mode, ScanOutput } from './engine.ts'
import type { SourceFile } from './files.ts'

/** Below the contract's 32 KiB limit for paths and code together. */
export const BATCH_BYTES = 30 * 1024

export type EnclaveAuth =
  /** An organisation agent's API key (`t3n_key_…`) that the owner allowed to scan. The code goes to the node over TLS. */
  | { kind: 'agent'; apiKey: string; ownerDid: string }
  /** A wallet key: an attested session, sealed to the enclave, the way the web app talks to it. */
  | { kind: 'wallet'; key: string }

export type EnclaveOptions = { auth: EnclaveAuth; tenantDid: string; mode: Mode; terms: string[]; ignore: string[]; nodeUrl?: string }

const size = (f: SourceFile) => Buffer.byteLength(f.path) + Buffer.byteLength(f.code) + 64

/** Splits a file that is too large for one call at line ends; `offset` is the line number of its first line minus one. */
export function pieces(f: SourceFile): (SourceFile & { offset: number })[] {
  if (size(f) <= BATCH_BYTES) return [{ ...f, offset: 0 }]
  const out: (SourceFile & { offset: number })[] = []
  let lines: string[] = []
  let bytes = 0
  let offset = 0
  let line = 0
  for (const l of f.code.split('\n')) {
    const n = Buffer.byteLength(l) + 1
    if (bytes + n > BATCH_BYTES - Buffer.byteLength(f.path) - 64 && lines.length) {
      out.push({ path: f.path, code: lines.join('\n'), offset })
      offset = line
      lines = []
      bytes = 0
    }
    // a single line longer than a batch is cut; its findings keep its line number
    lines.push(n > BATCH_BYTES / 2 ? l.slice(0, BATCH_BYTES / 2) : l)
    bytes += Math.min(n, BATCH_BYTES / 2)
    line++
  }
  if (lines.length) out.push({ path: f.path, code: lines.join('\n'), offset })
  return out
}

/** Files and pieces grouped into calls of at most BATCH_BYTES and 100 files. */
export function batches(files: SourceFile[]): (SourceFile & { offset: number })[][] {
  const out: (SourceFile & { offset: number })[][] = []
  let current: (SourceFile & { offset: number })[] = []
  let bytes = 0
  for (const p of files.flatMap(pieces)) {
    if (current.length && (bytes + size(p) > BATCH_BYTES || current.length === 100)) {
      out.push(current)
      current = []
      bytes = 0
    }
    current.push(p)
    bytes += size(p)
  }
  if (current.length) out.push(current)
  return out
}

/** What the enclave recorded: one audit entry per call, in the account's own history. */
export type EnclaveOutput = ScanOutput & { audit_refs: string[]; account?: string }

type Reply = { findings: Finding[]; truncated: boolean; ignored: number; scanned_rules_version: string; audit_ref?: string }
type Send = ((input: Record<string, unknown>) => Promise<Reply>) & { account?: string }

async function sender({ auth, tenantDid, nodeUrl }: EnclaveOptions): Promise<Send> {
  if (auth.kind === 'wallet') {
    // the full SDK (WebAssembly, sealed session) is loaded only for a wallet key
    const t3n = await import('@thrue/t3n')
    const session = await t3n.connect({ signer: { key: auth.key }, ...(nodeUrl ? { baseUrl: nodeUrl } : {}) })
    // a scan reaches no host outside the enclave, so it needs no permission: nothing is written, and no credit spent on it
    const call = t3n.gateway(session, tenantDid)
    return Object.assign((input: Record<string, unknown>) => call<Reply>('scan', input), { account: session.did })
  }
  const { agentCall } = await import('@thrue/t3n/agent')
  const call = agentCall({ apiKey: auth.apiKey, tenantDid, ownerDid: auth.ownerDid, ...(nodeUrl ? { baseUrl: nodeUrl } : {}) })
  return Object.assign((input: Record<string, unknown>) => call<Reply>('scan', input), { account: auth.ownerDid })
}

export async function scanEnclave(
  files: SourceFile[],
  options: EnclaveOptions,
  onBatch?: (done: number, total: number) => void,
): Promise<EnclaveOutput> {
  const send = await sender(options)
  const groups = batches(files)
  const result: EnclaveOutput = { findings: [], truncated: false, ignored: 0, rules_version: '', audit_refs: [], account: send.account }
  for (const [i, group] of groups.entries()) {
    const reply = await send({
      request_id: randomUUID(),
      files: group.map(({ path, code }) => ({ path, code })),
      mode: options.mode,
      redact_terms: options.terms,
      ignore: options.ignore,
    })
    // the contract numbers lines from the start of each piece
    const offsets = group.map(p => p.offset)
    let k = 0
    for (const f of reply.findings) {
      while (k < group.length - 1 && group[k]!.path !== f.path) k++
      result.findings.push({ ...f, line: f.line + (offsets[k] ?? 0) })
    }
    result.truncated ||= reply.truncated
    result.ignored += reply.ignored
    result.rules_version = reply.scanned_rules_version
    if (reply.audit_ref) result.audit_refs.push(reply.audit_ref)
    onBatch?.(i + 1, groups.length)
  }
  return result
}
