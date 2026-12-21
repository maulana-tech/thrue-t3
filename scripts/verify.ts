// The full quality gate for the contract, the packages and the web app. Independent steps run at the same time; typecheck:web waits for the build, which writes the
// route types it needs. Every step reports, and any failure fails the gate.
// Usage: corepack pnpm@10 verify
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { pnpm } from './pnpm.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const line = (s: string) => process.stdout.write(`${s}\n`)

type Result = { name: string; ok: boolean; seconds: number }

function run(name: string, args: string[]): Promise<Result> {
  const started = performance.now()
  const [bin = '', ...rest] = [...pnpm, ...args]
  return new Promise(resolve => {
    let out = ''
    const child = spawn(bin, rest, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
    const done = (ok: boolean) => {
      const seconds = (performance.now() - started) / 1000
      line(`\n${ok ? '✔' : '✘'} ${name} (${seconds.toFixed(1)} s)\n${out.trimEnd()}`)
      resolve({ name, ok, seconds })
    }
    child.stdout.on('data', d => {
      out += d
    })
    child.stderr.on('data', d => {
      out += d
    })
    child.on('error', e => {
      out += e.message
    })
    child.on('close', code => done(code === 0))
  })
}

const started = performance.now()
const results: Result[] = await Promise.all([
  run('lint', ['run', 'lint']),
  run('typecheck', ['run', 'typecheck']),
  run('unit tests', ['run', 'test']),
  run('contract fmt', ['run', 'contract:fmt']),
  run('contract lint', ['run', 'contract:lint']),
  run('contract test', ['run', 'contract:test']),
  run('contract wasm', ['run', 'contract:build']),
  run('build web', ['run', 'build:web']),
])
if (results.at(-1)?.ok) results.push(await run('typecheck web', ['run', 'typecheck:web']))
else line('\n- typecheck web skipped: the build failed')

line('\nSummary')
for (const r of results) line(`  ${r.ok ? '✔' : '✘'} ${r.name.padEnd(16)} ${r.seconds.toFixed(1).padStart(6)} s`)
const ok = results.every(r => r.ok)
line(`${ok ? 'All steps passed' : 'FAILED'} (${((performance.now() - started) / 1000).toFixed(0)} s)`)
process.exit(ok ? 0 : 1)
