// `.thrue-scan.json` in the folder the scan starts from.
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Mode, Severity } from './engine.ts'

export const CONFIG_FILE = '.thrue-scan.json'

export type Config = {
  mode?: Mode
  /** The lowest severity that fails the run. */
  failOn?: Severity | 'none'
  /** Glob patterns of paths not to scan, such as "test/fixtures/**". */
  ignorePaths?: string[]
  /** Fingerprints of findings that are not a problem. They hold no value, so the file can be committed. */
  ignore?: string[]
  /** Names and other values to report, such as customer or company names. */
  terms?: string[]
}

const MODES = ['secrets', 'pii', 'finance', 'all']
const SEVERITIES = ['critical', 'high', 'medium', 'none']
const strings = (v: unknown) => Array.isArray(v) && v.every(x => typeof x === 'string')

export async function loadConfig(cwd: string, file = CONFIG_FILE): Promise<Config> {
  let text: string
  try {
    text = await readFile(join(cwd, file), 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw e
  }
  const c = JSON.parse(text) as Config
  if (c.mode !== undefined && !MODES.includes(c.mode)) throw new Error(`${file}: mode must be one of ${MODES.join(', ')}`)
  if (c.failOn !== undefined && !SEVERITIES.includes(c.failOn)) throw new Error(`${file}: failOn must be one of ${SEVERITIES.join(', ')}`)
  for (const key of ['ignorePaths', 'ignore', 'terms'] as const)
    if (c[key] !== undefined && !strings(c[key])) throw new Error(`${file}: ${key} must be a list of strings`)
  if (c.ignore?.some(f => !/^[0-9a-f]{16}$/i.test(f))) throw new Error(`${file}: ignore holds fingerprints of 16 hex characters`)
  return c
}

export async function saveConfig(cwd: string, c: Config, file = CONFIG_FILE) {
  await writeFile(join(cwd, file), `${JSON.stringify(c, null, 2)}\n`)
}
