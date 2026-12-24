// Operator commands for the gateway contract on T3N.
//   pnpm t3n deploy              register contracts/gateway and set up its maps (repeat it after a failure)
//   pnpm t3n seal [model]        store FEATHERLESS_API_KEY and the model in the enclave's private maps
//   pnpm t3n sanctions <file>    publish the sanctions list: one address per line, # for comments
//   pnpm t3n sponsor <did> [hosts]  let this agent (the web server's) act for the app's own users, and reach the model
//                                   host and any extra hosts (comma separated) for them. Run again within 89 days.
//   pnpm t3n smoke               run all three guards once with invented data (spends credits)
//   pnpm t3n stats               write public usage totals to apps/web/public/t3n-usage.json
//   pnpm t3n balance             show the tenant's available T3N credits
//   pnpm t3n public              let callers outside the tenant (users, agents) reach the current version again
//   pnpm t3n probe [function]    call one function as the operator, with no input, and print the answer (card-get by default)
//   pnpm t3n agents <n> [credits]  make sure the trial pool has n agents of GATEWAY_ORG_DID, each funded once with
//                                  `credits` (50000 by default) from the operator's balance, and publish the pool.
//                                  Their keys go to my-t3n-app/.env, which git ignores; THRUE_AGENT_POOL there is the
//                                  value for the web server.
// Keys come from the environment (T3N_API_KEY, FEATHERLESS_API_KEY) and are never written to a file.
import { createHash } from 'node:crypto'
import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { formatTokens, TenantClient, toBaseUnits } from '@terminal3/t3n-sdk'
import { ask } from '@thrue/ai-guard/gateway'
import { getPolicy, requestPayment, setPolicy } from '@thrue/ops-guard'
import { scan } from '@thrue/sec-guard'
import {
  allEvents,
  allowGateway,
  allowSponsor,
  CHAIN_HOST,
  CONTRACT_TAIL,
  connect,
  gateway,
  LLM_HOST,
  MAPS,
  newRequestId,
  OPERATOR_MAPS,
  summarise,
} from '@thrue/t3n'

const path = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url))
const WASM = path('contracts/gateway/target/wasm/wasm32-wasip2/release/thrue_gateway.wasm')
const DEPLOYMENT = path('contracts/gateway/deployment.testnet.json')
const line = (s: string) => process.stdout.write(`${s}\n`)

/** T3N returns a contract id only once, at registration, and the map permissions need it. */
type Deployment = { tenant_did: string; version: string; contract_id: number; wasm_sha256: string }

function env(name: string): string {
  const v = process.env[name]?.trim()
  if (!v) throw new Error(`${name} is not set. Export it in this shell; do not put it in a file.`)
  return v
}

async function operator() {
  const session = await connect({ signer: { key: env('T3N_API_KEY') } })
  const tenant = new TenantClient({ t3n: session.client, baseUrl: session.baseUrl, tenantDid: session.did, environment: 'testnet' })
  await tenant.tenant.me()
  line(`Signed in as ${session.did}`)
  return { session, tenant, call: gateway(session, session.did) }
}

const readDeployment = async (): Promise<Deployment | null> => {
  try {
    return JSON.parse(await readFile(DEPLOYMENT, 'utf8'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

async function deploy() {
  const version = /^version = "([^"]+)"/m.exec(await readFile(path('contracts/gateway/Cargo.toml'), 'utf8'))?.[1]
  if (!version) throw new Error('contracts/gateway/Cargo.toml has no version')
  const wasm = await readFile(WASM).catch(() => {
    throw new Error('Build the contract first: pnpm contract:build')
  })
  const wasm_sha256 = createHash('sha256').update(wasm).digest('hex')
  const { session, tenant } = await operator()

  let current = await readDeployment()
  if (current?.tenant_did !== session.did || current.version !== version) {
    const { contract_id, name } = await tenant.contracts.register({ tail: CONTRACT_TAIL, version, wasm, public_functions: await exports() })
    current = { tenant_did: session.did, version, contract_id, wasm_sha256 }
    await writeFile(DEPLOYMENT, `${JSON.stringify(current, null, 2)}\n`)
    line(`Registered ${name} ${version} as contract ${contract_id}`)
  } else if (current.wasm_sha256 !== wasm_sha256) {
    throw new Error(`The contract changed but is still version ${version}. Raise it in Cargo.toml and build again.`)
  } else line(`${version} is already registered; checking its maps`)

  const only = { only: [current.contract_id] }
  for (const tail of Object.values(MAPS)) {
    const access = { readers: only, writers: OPERATOR_MAPS.includes(tail) ? { only: [] } : only }
    const exists = (await tenant.maps.getStatus(tail)) === 'active'
    if (exists) await tenant.maps.update(tail, access)
    else await tenant.maps.create({ tail, visibility: 'private', ...access })
    line(`  ${exists ? 'updated' : 'created'} ${tail}`)
  }
  line(`\nSet THRUE_TENANT_DID=${session.did} for the web app.`)
}

/**
 * Every export of the contract. T3N lets only the tenant's own members call a function it was not told is public, and
 * every caller of the gateway is outside the tenant: people with their own wallet, the server's agent, trial agents.
 * The contract checks each caller itself (owner only, sponsor only, operator only), so all of them are listed.
 */
async function exports(): Promise<string[]> {
  const wit = await readFile(path('contracts/gateway/wit/world.wit'), 'utf8')
  const names = [...wit.matchAll(/^\s{2}([a-z][a-z-]*):\s+func\(/gm)].map(m => m[1]!)
  if (names.length < 10) throw new Error('Could not read the exports from world.wit')
  return names
}

async function publicFunctions() {
  const { tenant } = await operator()
  const list = await exports()
  await tenant.contracts.setPublicFunctions({ tail: CONTRACT_TAIL, public_functions: list })
  line(`${list.length} functions of the current version are callable from outside the tenant`)
}

async function seal(model = 'Qwen/Qwen2.5-72B-Instruct') {
  const key = env('FEATHERLESS_API_KEY')
  const { tenant } = await operator()
  await tenant.maps.entrySet(MAPS.secrets, 'featherless_api_key', key)
  await tenant.maps.entrySet(MAPS.config, 'provider', JSON.stringify({ model, max_tokens: 1024 }))
  line(`Sealed the provider key; model: ${model}`)
}

async function sanctions(file?: string) {
  if (!file) throw new Error('Usage: pnpm t3n sanctions <file>')
  const text = await readFile(file, 'utf8')
  const lines = text.split('\n').map(l => l.replace(/#.*/, '').replace(/\s/g, '').toLowerCase())
  // byte order, which is what the contract's binary search expects
  const addresses = [...new Set(lines.filter(Boolean))].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
  if (!addresses.length) throw new Error('The file holds no address')
  const hash = createHash('sha256').update(addresses.join('\n')).digest('hex').slice(0, 12)
  const version = `${new Date().toISOString().slice(0, 10)}-${hash}`
  const { tenant } = await operator()
  await tenant.maps.entrySet(MAPS.sanctions, 'current', JSON.stringify({ version, addresses }))
  line(`Published ${addresses.length} addresses as ${version}`)
}

async function sponsor(did?: string, hosts?: string) {
  if (!did || !/^did:t3n:[0-9a-f]{40}$/.test(did)) throw new Error('Usage: pnpm t3n sponsor did:t3n:<40 hex>')
  const { session, tenant } = await operator()
  await tenant.maps.entrySet(MAPS.config, 'sponsor', JSON.stringify({ did }))
  // an agent's API key cannot write a grant for itself, so the operator grants it the model hosts
  const extra = (hosts ?? '')
    .split(',')
    .map(h => h.trim())
    .filter(Boolean)
  await allowSponsor(session, session.did, did, { days: 89, hosts: extra })
  line(
    `${did} may now act for the app's own users and reach ${[LLM_HOST, ...extra, CHAIN_HOST].join(', ')} until ${new Date(Date.now() + 89 * 86_400_000).toISOString().slice(0, 10)}`,
  )
}

async function smoke() {
  const { session, call } = await operator()
  const before = await session.client.getBalance()
  await allowGateway(session, session.did)

  const found = await scan(call, `const key = 'ghp_${'a1B2c3D4e5F6'.repeat(3)}'`)
  line(`sec-guard: ${found.findings.map(f => f.type).join(', ')}`)

  const { policy } = await getPolicy(call)
  if (!policy)
    await setPolicy(call, 0, { allowlist: ['smoke-vendor'], limits: { USD: { approve_above: 100, deny_above: 1000, daily_max: 5000 } } })
  const payment = {
    request_id: newRequestId(),
    purpose: 'agent',
    currency: 'USD',
    lines: [{ counterparty: 'not-on-the-list', amount_minor: 1 }],
  } as const
  const { receipt } = await requestPayment(call, { ...payment, lines: [...payment.lines] })
  line(`ops-guard: ${receipt.decision} (${receipt.reason})`)

  const iban = 'DE89370400440532013000'
  const answer = await ask(call, { instruction: 'Repeat the account number.', input: `Pay EUR 5,000 to ${iban}`, preset: 'invoice' })
  line(`ai-guard: ${answer.status === 'ok' ? `ok, value restored: ${answer.answer.includes(iban)}` : `failed (${answer.code})`}`)

  const after = await session.client.getBalance()
  line(`Credits used: ${formatTokens(before.available - after.available)}`)
  const ok = found.findings.length > 0 && receipt.decision === 'denied' && answer.status === 'ok'
  if (!ok) throw new Error('The smoke test failed')
}

async function probe(fn = 'card-get') {
  const { call } = await operator()
  line(JSON.stringify(await call(fn as never, {})))
}

async function stats() {
  const { session, call } = await operator()
  await allowGateway(session, session.did)
  const snapshot = summarise(await allEvents(call))
  await mkdir(path('apps/web/public'), { recursive: true })
  await writeFile(path('apps/web/public/t3n-usage.json'), `${JSON.stringify(snapshot, null, 2)}\n`)
  line(`${snapshot.calls} calls by ${snapshot.users} users`)
}

async function balance() {
  const { session } = await operator()
  const b = await session.client.getBalance()
  line(`${formatTokens(b.available)} credits available (reserved ${formatTokens(b.reserved)})`)
}

// The trial pool's state lives in my-t3n-app/.env, so a run that stopped half way is resumed, never repeated: an agent is
// created once and funded once. A slot left in "creating" or "funding" stops the run, to be checked by hand.
const ENV_FILE = path('my-t3n-app/.env')
const readEnv = (): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const l of readFileSync(ENV_FILE, 'utf8').split('\n')) {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/.exec(l)
    if (m) out[m[1]!] = m[2]!.startsWith('"') ? JSON.parse(m[2]!) : m[2]!
  }
  return out
}
function saveEnv(values: Record<string, string>) {
  let text = readFileSync(ENV_FILE, 'utf8')
  for (const [name, value] of Object.entries(values)) {
    if (/[\r\n]/.test(value)) throw new Error(`${name} must be one line`)
    const row = `${name}=${JSON.stringify(value)}`
    const re = new RegExp(`^\\s*${name}\\s*=.*$`, 'm')
    text = re.test(text) ? text.replace(re, () => row) : `${text}${text.endsWith('\n') ? '' : '\n'}${row}\n`
  }
  writeFileSync(`${ENV_FILE}.tmp`, text, { mode: 0o600 })
  renameSync(`${ENV_FILE}.tmp`, ENV_FILE)
  chmodSync(ENV_FILE, 0o600)
}

async function agents(count?: string, credits?: string) {
  const n = Number(count)
  const amount = Number(credits ?? 50_000)
  if (!Number.isInteger(n) || n < 1 || n > 200) throw new Error('Usage: pnpm t3n agents <1-200> [credits]')
  if (!Number.isInteger(amount) || amount < 10_000 || amount > 1_000_000) throw new Error('credits must be 10000 to 1000000')
  const org = readEnv().GATEWAY_ORG_DID
  if (!org) throw new Error('GATEWAY_ORG_DID is not in my-t3n-app/.env')
  const { session, tenant } = await operator()
  const before = await session.client.getBalance()
  for (let i = 1; i <= n; i++) {
    const slot = `GATEWAY_POOL_${String(i).padStart(3, '0')}`
    let e = readEnv()
    const state = e[`${slot}_STATE`]
    if (state === 'creating' || state === 'funding')
      throw new Error(`${slot} stopped while ${state}. Check it under the organisation's agents, then set ${slot}_STATE by hand.`)
    if (!state) {
      saveEnv({ [`${slot}_STATE`]: 'creating' })
      const agent = await session.client.createAgent(org, `Thrue-T3 trial ${i}`)
      saveEnv({ [`${slot}_DID`]: agent.agentDid.value, [`${slot}_KEY`]: agent.apiKey, [`${slot}_STATE`]: 'created' })
      line(`${slot}: created ${agent.agentDid.value}`)
      e = readEnv()
    }
    if (e[`${slot}_STATE`] === 'created') {
      saveEnv({ [`${slot}_STATE`]: 'funding' })
      await session.client.fundAgent(e[`${slot}_DID`]!, toBaseUnits(amount), { note: 'Thrue-T3 trial agent' })
      saveEnv({ [`${slot}_STATE`]: 'funded', [`${slot}_CREDITS`]: String(amount) })
      line(`${slot}: funded with ${amount} credits`)
    }
  }
  // every funded slot, also ones above n from an earlier, larger run
  const e = readEnv()
  const funded = Object.keys(e)
    .filter(k => /^GATEWAY_POOL_\d{3}_STATE$/.test(k) && e[k] === 'funded')
    .map(k => k.slice(0, -'_STATE'.length))
    .sort()
  const pool = Object.fromEntries(funded.map(s => [tenantHexOf(e[`${s}_DID`]!), e[`${s}_KEY`]!]))
  await tenant.maps.entrySet(MAPS.config, 'agent-pool', JSON.stringify({ dids: Object.keys(pool).map(h => `did:t3n:${h}`) }))
  saveEnv({ THRUE_AGENT_POOL: JSON.stringify(pool) })
  const after = await session.client.getBalance()
  line(`${funded.length} trial agents in the pool. Spent ${formatTokens(before.available - after.available)} credits.`)
}
const tenantHexOf = (did: string) => {
  const m = /^did:t3n:([0-9a-f]{40})$/.exec(did)
  if (!m) throw new Error('An agent DID did not look like did:t3n:<40 hex>')
  return m[1]!
}

const commands: Record<string, (arg?: string, more?: string) => Promise<void>> = {
  deploy,
  seal,
  sanctions,
  sponsor,
  smoke,
  stats,
  balance,
  agents,
  probe,
  public: publicFunctions,
}
const [name = '', arg, more] = process.argv.slice(2)
const command = Object.hasOwn(commands, name) ? commands[name] : undefined
if (!command) {
  line(`Usage: pnpm t3n <${Object.keys(commands).join('|')}>`)
  process.exit(1)
}
try {
  await command(arg, more)
  process.exit(0)
} catch (e) {
  process.stderr.write(`${e instanceof Error ? e.message : 'Failed'}\n`)
  process.exit(1)
}
