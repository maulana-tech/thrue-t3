// The sec-guard rules, compiled from the same Rust code that runs in the enclave (contracts/scan-engine).
import { readFile } from 'node:fs/promises'

export type Mode = 'secrets' | 'pii' | 'finance' | 'all'
export type Severity = 'critical' | 'high' | 'medium'

export type Finding = {
  path?: string
  line: number
  type: string
  severity: Severity
  message: string
  /** The line with detected values replaced by their type and other string and comment text by `…`. */
  redactedExcerpt: string
  /** Hash of the path, the type and the redacted line. It holds no value. */
  fingerprint: string
}

export type ScanInput = { files: { path: string; code: string }[]; mode?: Mode; terms?: string[]; ignore?: string[] }
export type ScanOutput = { findings: Finding[]; truncated: boolean; ignored: number; rules_version: string }

type Exports = {
  memory: WebAssembly.Memory
  alloc: (len: number) => number
  scan: (ptr: number, len: number) => bigint
  release: (ptr: number, len: number) => void
}

let engine: Promise<Exports> | undefined

function load(): Promise<Exports> {
  engine ??= readFile(new URL('../engine/thrue_scan_engine.wasm', import.meta.url))
    .then(bytes => WebAssembly.instantiate(bytes, {}))
    .then(({ instance }) => instance.exports as unknown as Exports)
  return engine
}

/** Runs the rules on this machine: nothing is sent anywhere. */
export async function scanLocal(input: ScanInput): Promise<ScanOutput> {
  const e = await load()
  const bytes = new TextEncoder().encode(JSON.stringify(input))
  const ptr = e.alloc(bytes.length)
  new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes)
  const packed = e.scan(ptr, bytes.length)
  const outPtr = Number(packed >> 32n)
  const outLen = Number(packed & 0xffffffffn)
  const out = JSON.parse(new TextDecoder().decode(new Uint8Array(e.memory.buffer, outPtr, outLen)))
  e.release(outPtr, outLen)
  if (out.error) throw new Error(out.error)
  return out
}
