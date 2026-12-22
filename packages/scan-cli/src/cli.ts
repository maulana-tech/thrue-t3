// thrue-scan: find leaked secrets, personal data and risky payment code before code is shared.
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { CONFIG_FILE, loadConfig, saveConfig } from './config.ts'
import { type EnclaveAuth, scanEnclave } from './enclave.ts'
import { type Mode, type ScanOutput, type Severity, scanLocal } from './engine.ts'
import { ignoredPath, listFiles, readSources } from './files.ts'
import { failing, type Summary, sarif, text } from './report.ts'

export const VERSION = '0.1.0'

const HELP = `thrue-scan [paths…] [options]

Scans the files git tracks (or the paths given) for leaked secrets, personal data and risky payment code.
By default the rules run on this machine and nothing is sent anywhere.

  --mode <m>            secrets | pii | finance | all (default all)
  --changed-since <ref> only files changed since a git ref, such as origin/main
  --format <f>          text | json | sarif (default text)
  --output <file>       write the report to a file instead of stdout
  --sarif <file>        also write a SARIF report there, from the same run
  --fail-on <s>         critical | high | medium | none (default high): exit 1 at this severity or above
  --term <value>        also report this value (a name, a company); repeatable
  --config <file>       default ${CONFIG_FILE}
  --baseline            add every current finding to the config's ignore list, then exit 0
  --enclave             run the rules in the Thrue-Term gateway on T3N; the call is recorded in your history
  -h, --help            this text
  -v, --version         the version

--enclave reads THRUE_TENANT_DID (the gateway's tenant) and either
  THRUE_AGENT_KEY and THRUE_OWNER_DID   an agent the owner allowed to scan (for CI), or
  T3N_API_KEY                           your own wallet key (a session sealed to the enclave).
Exit codes: 0 no finding at --fail-on or above, 1 findings, 2 usage or other error.`

const MODES = ['secrets', 'pii', 'finance', 'all']
const FAIL = ['critical', 'high', 'medium', 'none']

function enclaveAuth(env: NodeJS.ProcessEnv): { auth: EnclaveAuth; tenantDid: string } {
  const tenantDid = env.THRUE_TENANT_DID?.trim()
  if (!tenantDid) throw new Error('--enclave needs THRUE_TENANT_DID')
  const apiKey = env.THRUE_AGENT_KEY?.trim()
  const ownerDid = env.THRUE_OWNER_DID?.trim()
  if (apiKey) {
    if (!ownerDid) throw new Error('THRUE_AGENT_KEY needs THRUE_OWNER_DID: the account that allowed the agent')
    return { auth: { kind: 'agent', apiKey, ownerDid }, tenantDid }
  }
  const key = env.T3N_API_KEY?.trim()
  if (key) return { auth: { kind: 'wallet', key }, tenantDid }
  throw new Error('--enclave needs THRUE_AGENT_KEY and THRUE_OWNER_DID, or T3N_API_KEY')
}

type Io = { cwd?: string; env?: NodeJS.ProcessEnv; out?: { write: (s: string) => unknown }; err?: { write: (s: string) => unknown } }

export async function main(
  argv: string[],
  { cwd = process.cwd(), env = process.env, out = process.stdout, err = process.stderr }: Io = {},
): Promise<number> {
  const say = (s: string) => out.write(`${s}\n`)
  const warn = (s: string) => err.write(`${s}\n`)
  let args: ReturnType<typeof parse>
  const parse = (a: string[]) =>
    parseArgs({
      args: a,
      allowPositionals: true,
      options: {
        mode: { type: 'string' },
        'changed-since': { type: 'string' },
        format: { type: 'string', default: 'text' },
        output: { type: 'string' },
        sarif: { type: 'string' },
        'fail-on': { type: 'string' },
        term: { type: 'string', multiple: true, default: [] },
        config: { type: 'string', default: CONFIG_FILE },
        baseline: { type: 'boolean', default: false },
        enclave: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
    })
  try {
    args = parse(argv)
  } catch (e) {
    warn(`${(e as Error).message}\n\n${HELP}`)
    return 2
  }
  const o = args.values
  if (o.help || o.version) {
    say(o.help ? HELP : VERSION)
    return 0
  }
  try {
    const root = resolve(cwd)
    const config = await loadConfig(root, o.config)
    const mode = (o.mode ?? config.mode ?? 'all') as Mode
    const failOn = (o['fail-on'] ?? config.failOn ?? 'high') as Severity | 'none'
    if (!MODES.includes(mode)) throw new Error(`--mode must be one of ${MODES.join(', ')}`)
    if (!FAIL.includes(failOn)) throw new Error(`--fail-on must be one of ${FAIL.join(', ')}`)
    if (!['text', 'json', 'sarif'].includes(o.format)) throw new Error('--format must be text, json or sarif')

    const paths = (await listFiles(root, { paths: args.positionals, changedSince: o['changed-since'] })).filter(
      p => !ignoredPath(p, config.ignorePaths ?? []) && p !== o.config,
    )
    const { files, skipped } = await readSources(root, paths)
    const terms = [...(config.terms ?? []), ...o.term]
    const ignore = o.baseline ? [] : (config.ignore ?? [])

    let result: ScanOutput
    if (o.enclave) {
      const { auth, tenantDid } = enclaveAuth(env)
      result = await scanEnclave(files, { auth, tenantDid, mode, terms, ignore, nodeUrl: env.T3N_NODE_URL }, (d, n) =>
        warn(`enclave: batch ${d} of ${n}`),
      )
    } else {
      result = { findings: [], truncated: false, ignored: 0, rules_version: '' }
      for (const file of files) {
        const r = await scanLocal({ files: [file], mode, terms, ignore })
        result.findings.push(...r.findings)
        result.truncated ||= r.truncated
        result.ignored += r.ignored
        result.rules_version = r.rules_version
      }
    }

    if (o.baseline) {
      const fingerprints = [...new Set([...(config.ignore ?? []), ...result.findings.map(f => f.fingerprint)])].sort()
      await saveConfig(root, { ...config, ignore: fingerprints }, o.config)
      say(`${result.findings.length} findings added to ${o.config}. Review it before you commit it.`)
      return 0
    }

    const summary: Summary = {
      files: files.length,
      findings: result.findings,
      ignored: result.ignored,
      truncated: result.truncated,
      skipped: skipped.length,
      rulesVersion: result.rules_version,
      where: o.enclave ? 'enclave' : 'local',
    }
    const report =
      o.format === 'json'
        ? JSON.stringify({ ...summary, skipped }, null, 2)
        : o.format === 'sarif'
          ? JSON.stringify(sarif(summary, VERSION), null, 2)
          : text(summary)
    if (o.sarif) await writeFile(resolve(cwd, o.sarif), `${JSON.stringify(sarif(summary, VERSION), null, 2)}\n`)
    if (o.output) await writeFile(resolve(cwd, o.output), `${report}\n`)
    else say(report)
    return failing(result.findings, failOn).length ? 1 : 0
  } catch (e) {
    warn(`thrue-scan: ${(e as Error).message ?? e}`)
    return 2
  }
}
