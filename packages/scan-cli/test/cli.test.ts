import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { explain } from '../src/cli.ts'
import { BATCH_BYTES, batches, pieces } from '../src/enclave.ts'
import { main, scanLocal } from '../src/index.ts'
import { text } from '../src/report.ts'

const KEY = `ghp_${'a1B2c3D4e5F6'.repeat(3)}`

function sink() {
  let text = ''
  const stream = new Writable({
    write(chunk, _enc, done) {
      text += chunk
      done()
    },
  })
  return { stream, text: () => text }
}

async function cli(cwd: string, args: string[]) {
  const out = sink()
  const err = sink()
  const code = await main(args, { cwd, env: {}, out: out.stream, err: err.stream })
  return { code, out: out.text(), err: err.text() }
}

function repo(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'thrue-scan-'))
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'user.name', 'test')
  for (const [path, code] of Object.entries(files)) writeFileSync(join(dir, path), code)
  git('add', '.')
  git('commit', '-qm', 'base')
  return { dir, git }
}

test('the local engine finds a key and never returns it', async () => {
  const r = await scanLocal({ files: [{ path: 'a.ts', code: `const k = '${KEY}'` }] })
  assert.equal(r.findings.length, 1)
  assert.equal(r.findings[0]!.type, 'API_KEY')
  assert.equal(r.findings[0]!.path, 'a.ts')
  assert.match(r.findings[0]!.fingerprint, /^[0-9a-f]{16}$/)
  assert.ok(!JSON.stringify(r).includes('a1B2c3'))
  assert.match(r.rules_version, /^\d{4}-\d\d-\d\d\.\d+$/)
})

test('exit codes follow --fail-on, and a baseline silences what is there now', async () => {
  const { dir } = repo({ 'app.ts': `const k = '${KEY}'\nconst mail = 'budi@kantor.co.id'\n`, 'ok.ts': 'export const one = 1\n' })
  assert.equal((await cli(dir, [])).code, 1)
  assert.equal((await cli(dir, ['--fail-on', 'none'])).code, 0)
  assert.equal((await cli(dir, ['--mode', 'pii', '--fail-on', 'high'])).code, 0, 'an e-mail is medium')
  assert.equal((await cli(dir, ['--mode', 'pii', '--fail-on', 'medium'])).code, 1)
  assert.equal((await cli(dir, ['--mode', 'wrong'])).code, 2)

  assert.equal((await cli(dir, ['--baseline'])).code, 0)
  const config = JSON.parse(readFileSync(join(dir, '.thrue-scan.json'), 'utf8'))
  assert.equal(config.ignore.length, 2)
  assert.ok(!JSON.stringify(config).includes('a1B2c3') && !JSON.stringify(config).includes('budi'), 'the config holds no value')
  const again = await cli(dir, ['--fail-on', 'medium'])
  assert.equal(again.code, 0)
  assert.match(again.out, /2 ignored/)
})

test('--changed-since scans only what changed, and ignorePaths is honoured', async () => {
  const { dir, git } = repo({ 'old.ts': `const k = '${KEY}'\n` })
  writeFileSync(join(dir, 'new.ts'), "const password = 'hunter22'\n")
  writeFileSync(join(dir, 'fixture.ts'), "const password = 'hunter33'\n")
  git('add', '.')
  git('commit', '-qm', 'more')
  writeFileSync(join(dir, '.thrue-scan.json'), JSON.stringify({ ignorePaths: ['fixture.*'] }))
  const r = await cli(dir, ['--changed-since', 'HEAD~1', '--format', 'json'])
  const report = JSON.parse(r.out)
  assert.deepEqual(
    report.findings.map((f: { path: string }) => f.path),
    ['new.ts'],
  )
  assert.equal(report.files, 1)
})

test('SARIF carries the rule, the place and the fingerprint', async () => {
  const { dir } = repo({ 'a.ts': `\nconst k = '${KEY}'\n` })
  const r = await cli(dir, ['--format', 'sarif'])
  const log = JSON.parse(r.out)
  assert.equal(log.version, '2.1.0')
  const [result] = log.runs[0].results
  assert.equal(result.ruleId, 'API_KEY')
  assert.equal(result.level, 'error')
  assert.deepEqual(result.locations[0].physicalLocation, { artifactLocation: { uri: 'a.ts' }, region: { startLine: 2 } })
  assert.match(result.partialFingerprints['thrueScan/v1'], /^[0-9a-f]{16}$/)
  assert.equal(log.runs[0].tool.driver.rules[0].id, 'API_KEY')
  const both = await cli(dir, ['--sarif', 'out.sarif'])
  assert.match(both.out, /API_KEY/)
  assert.equal(JSON.parse(readFileSync(join(dir, 'out.sarif'), 'utf8')).runs[0].results.length, 1)
})

test('--enclave without credentials stops before reading the network', async () => {
  const { dir } = repo({ 'a.ts': '1\n' })
  const r = await cli(dir, ['--enclave'])
  assert.equal(r.code, 2)
  // the gateway has a default, so only the key is asked for, with where to get one
  assert.match(r.err, /T3N_API_KEY.*claim-page/)
  assert.doesNotMatch(r.err, /THRUE_TENANT_DID/)
})

test("T3N's refusals say what to do", () => {
  const e = (code: string) => Object.assign(new Error('raw'), { code })
  assert.match(explain(e('insufficient_credit')), /10,000 credits.*claim-page/)
  assert.match(explain(e('rate_limited')), /--changed-since/)
  assert.match(explain(e('unauthorized')), /T3N_API_KEY/)
  assert.equal(explain(new Error('plain')), 'plain')
})

test('an enclave run names its audit entries and whose history holds them', () => {
  const base = { files: 2, findings: [], ignored: 0, truncated: false, skipped: 0, rulesVersion: 'r', where: 'enclave' as const }
  const out = text({ ...base, audit: { refs: ['ab12', 'cd34'], account: 'did:t3n:1234' } })
  assert.match(out, /history of did:t3n:1234: ab12, cd34/)
  assert.doesNotMatch(text(base), /history/)
})

test('enclave batches stay under the contract limit and keep line numbers', () => {
  const big = Array.from({ length: 4000 }, (_, i) => `const line${i} = ${i}`).join('\n')
  const parts = pieces({ path: 'big.ts', code: big })
  assert.ok(parts.length > 1)
  assert.equal(parts[0]!.offset, 0)
  assert.equal(
    parts.map(p => p.code.split('\n').length).reduce((a, b) => a + b),
    4000,
  )
  assert.equal(parts[1]!.offset, parts[0]!.code.split('\n').length)
  const groups = batches([
    { path: 'big.ts', code: big },
    { path: 'small.ts', code: 'x' },
  ])
  for (const g of groups) assert.ok(g.reduce((n, f) => n + f.path.length + f.code.length + 64, 0) <= BATCH_BYTES)
  assert.deepEqual(groups.flat().filter(f => f.path === 'small.ts').length, 1)
})

test('the bundled engine is built from the current rules', async () => {
  const source = readFileSync(new URL('../../../contracts/gateway/src/detect.rs', import.meta.url), 'utf8')
  const want = /RULES_VERSION: &str = "([^"]+)"/.exec(source)?.[1]
  const r = await scanLocal({ files: [] })
  assert.equal(r.rules_version, want, 'rebuild it: corepack pnpm@10 --filter thrue-scan build:engine')
})
