// Live end-to-end check of the gateway on T3N testnet, with invented data. It spends credits.
//   T3N_API_KEY=… THRUE_TENANT_DID=… [AGENT_DID=… AGENT_API_KEY=…] node scripts/e2e-live.ts
// The signed-in key is the owner. With an agent, the owner allows it for a few minutes and revokes it at the end.
import assert from 'node:assert/strict'
import * as sdk from '@terminal3/t3n-sdk'
import {
  deleteSchedule,
  getPolicy,
  listSchedules,
  type Receipt,
  requestPayment,
  resolvePayment,
  runDue,
  setPolicy,
  setSchedule,
} from '@thrue/ops-guard'
import { scan } from '@thrue/sec-guard'
import {
  type AgentFunction,
  allowAgent,
  connect,
  contractName,
  gateway,
  LLM_HOST,
  listAgents,
  newRequestId,
  retryRateLimited,
  revokeAgent,
} from '@thrue/t3n'

const need = (name: string) => {
  const v = process.env[name]?.trim()
  if (!v) throw new Error(`${name} is not set`)
  return v
}
// a currency of its own per run: the contract keeps each day's totals, so a second run on the same day starts fresh
const CUR = `T${Date.now().toString(36).toUpperCase().slice(-7)}`
const step = (s: string) => process.stdout.write(`✔ ${s}\n`)

const tenantDid = need('THRUE_TENANT_DID')
const session = await connect({ signer: { key: need('T3N_API_KEY') } })
const owner = session.did
const call = gateway(session, tenantDid)
const balance = async () => ((await session.client.getBalance()) as { available?: unknown }).available
process.stdout.write(`owner ${owner}\n`)

// sec-guard: several files, paths, fingerprints and an ignore list
const files = [
  { path: 'src/config.ts', code: `export const stripe = "${['sk', 'live', '51HxQ2eKz8Qw3rT6yU9iO0pA4sD7fG1hJ'].join('_')}"\n` },
  { path: 'deploy/run.py', code: 'import os\n\nsecret_blob = "q8ZtR2mX7vB4nL9kP3wY6cH1jF5dS0aG"\n' },
  { path: 'src/ok.ts', code: 'const name = process.env.API_KEY\nconst label = "SECRET_NAME"\n' },
]
const first = await scan(call, files, { mode: 'secrets' })
assert.equal(first.files, 3)
const paths = new Set(first.findings.map(f => f.path))
assert.ok(paths.has('src/config.ts') && paths.has('deploy/run.py') && !paths.has('src/ok.ts'), JSON.stringify(first.findings))
assert.ok(first.findings.every(f => /^[0-9a-f]{16}$/.test(f.fingerprint)))
assert.ok(
  first.findings.every(f => !f.redactedExcerpt.includes('51HxQ2eKz8Qw3') && !f.redactedExcerpt.includes('q8ZtR2mX7v')),
  'no secret comes back',
)
const fp = first.findings.find(f => f.path === 'src/config.ts')!.fingerprint
const again = await scan(call, files, { mode: 'secrets', ignore: [fp] })
assert.equal(again.ignored, 1)
assert.ok(!again.findings.some(f => f.fingerprint === fp))
step(`sec-guard: ${first.findings.length} findings in 2 of 3 files; 1 ignored by fingerprint`)

// ops-guard: limits per counterparty and per agent
const agentDid = process.env.AGENT_DID?.trim()
const base = (await getPolicy(call)).policy?.version ?? 0
await setPolicy(call, base, {
  allowlist: ['0xe2e-vendor', '0xe2e-small'],
  limits: { [CUR]: { approve_above: 10_000, deny_above: 100_000, daily_max: 1_000_000 } },
  counterparty_limits: [{ counterparty: '0xE2E-small', currency: CUR, max_per_payment: 2_000 }],
  agent_limits: agentDid ? [{ agent: agentDid, currency: CUR, max_per_payment: 5_000, daily_max: 8_000 }] : [],
})
const pay = async (to: string, amount: number, purpose: 'vendor' | 'agent' = 'vendor', c = call) =>
  (await requestPayment(c, { request_id: newRequestId(), purpose, currency: CUR, lines: [{ counterparty: to, amount_minor: amount }] }))
    .receipt
const verdict = (r: Receipt) => `${r.decision}/${r.reason}`
assert.equal(verdict(await pay('0xe2e-small', 2_001)), 'denied/above_counterparty_limit')
assert.equal(verdict(await pay('0xe2e-small', 2_000)), 'allowed/within_policy')
step('ops-guard: the counterparty limit holds')

const waiting = await pay('0xe2e-vendor', 25_000)
assert.equal(waiting.decision, 'approval_required')
const approved = await resolvePayment(call, waiting.request_id, true)
assert.equal(approved.receipt.decision, 'approved')
assert.equal(approved.anchored, true)
step('ops-guard: a large payment waited and was approved')

// scheduler: due now, decided once, next run a month later
const now = Math.floor(Date.now() / 1000)
const id = `e2e-${now.toString(36)}`
await setSchedule(call, {
  id,
  name: 'e2e hosting',
  purpose: 'vendor',
  currency: CUR,
  lines: [{ counterparty: '0xe2e-vendor', amount_minor: 4_900 }],
  every: 'monthly',
  start_at: now - 60,
})
const ran = await runDue(call)
const mine = ran.runs.find(r => r.schedule_id === id)
assert.equal(mine?.decision, 'allowed', JSON.stringify(ran))
assert.equal((await runDue(call)).runs.filter(r => r.schedule_id === id).length, 0, 'a second run decides nothing twice')
const listed = (await listSchedules(call)).schedules.find(s => s.id === id)!
assert.equal(listed.runs, 1)
assert.ok(listed.next_at! - (now - 60) >= 28 * 86_400)
step('scheduler: the due run was allowed once; the next run is next month')

// an agent asks through its API key: invoke goes over TLS to the node, not sealed to the enclave
if (agentDid) {
  const apiKey = need('AGENT_API_KEY')
  // the agent may be the web server's sponsor, whose model grant comes from this account: put it back afterwards
  const before = (await listAgents(session, tenantDid)).find(a => a.did === agentDid)
  await allowAgent(session, tenantDid, agentDid, ['scan', 'guard-action', 'run-due'], { days: 1, hosts: [] })
  sdk.setEnvironment('testnet')
  const baseUrl = sdk.getNodeUrl()
  const contract_id = contractName(tenantDid)
  const agentCall = (<T>(function_name: string, input: Record<string, unknown>) =>
    retryRateLimited(() =>
      sdk.withContractVersion(baseUrl, contract_id, contract_version =>
        sdk.invoke<T>({ baseUrl, apiKey, request: { contract_id, contract_version, function_name, pii_did: owner, input } }),
      ),
    )) as typeof call
  try {
    const s = await scan(agentCall, files.slice(0, 1), { mode: 'secrets' })
    assert.ok(s.findings.length > 0)
    const small = await pay('0xe2e-vendor', 4_000, 'agent', agentCall)
    assert.equal(verdict(small), 'allowed/within_policy')
    assert.equal(small.requested_by, agentDid)
    assert.equal(verdict(await pay('0xe2e-vendor', 5_001, 'agent', agentCall)), 'denied/above_agent_limit')
    assert.equal(verdict(await pay('0xe2e-vendor', 4_500, 'agent', agentCall)), 'denied/agent_daily_limit')
    await runDue(agentCall)
    await assert.rejects(listSchedules(agentCall), /owner_only|not allowed|denied|grant/i)
    step('agent: scanned, was held to its own limits, may run due schedules but not list them')
  } finally {
    await revokeAgent(session, tenantDid, agentDid)
    if (before) {
      const days = before.expires_at ? Math.min(89, Math.max(1, Math.floor((before.expires_at - Date.now() / 1000) / 86_400))) : 30
      const hosts = before.hosts.filter(h => h !== LLM_HOST)
      await allowAgent(session, tenantDid, agentDid, before.functions as AgentFunction[], { days, hosts })
    }
  }
}

await deleteSchedule(call, id)
await setPolicy(call, base + 1, {
  allowlist: ['0xe2e-vendor', '0xe2e-small'],
  limits: { USD: { approve_above: 10_000, deny_above: 100_000, daily_max: 1_000_000 } },
})
step(`cleaned up; balance ${await balance()}`)
