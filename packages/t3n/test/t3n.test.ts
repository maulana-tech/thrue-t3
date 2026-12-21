import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  agentGrants,
  agentsIn,
  allowAgent,
  allowModelHost,
  MAPS,
  revokeAgent,
  type Session,
  selfGrants,
  summarise,
  toGatewayError,
  USER_FUNCTIONS,
} from '../src/index.ts'
import { relay } from '../src/relay.ts'

const TENANT = `did:t3n:${'9'.repeat(40)}`
const USER = `did:t3n:${'1'.repeat(40)}`
const contract = (file: string) => readFileSync(new URL(`../../../contracts/gateway/${file}`, import.meta.url), 'utf8')

test('names match the contract', () => {
  const inRust = [...contract('src/core.rs').matchAll(/pub const \w+: &str = "(tt-[a-z-]+)"/g)].map(m => m[1])
  assert.deepEqual(inRust.sort(), Object.values(MAPS).sort())
  const exported = [...contract('wit/world.wit').matchAll(/^ {2}([a-z-]+):\s+func/gm)].map(m => m[1])
  assert.deepEqual(exported.sort(), [...USER_FUNCTIONS, 'stats'].sort())
})

test('only the model call may reach the model host', () => {
  const grants = selfGrants(USER, TENANT)
  assert.equal(grants.length, USER_FUNCTIONS.length)
  for (const g of grants) assert.deepEqual(g.allowed_hosts, g.function === 'safe-llm-call' ? ['api.featherless.ai'] : undefined)
  assert.deepEqual(
    agentGrants(USER, TENANT).map(g => g.function),
    ['guard-action'],
  )
  assert.throws(() => agentGrants(USER, TENANT, ['resolve-action' as never]))
  assert.throws(() => selfGrants(USER, 'did:t3n:nope'))
})

test('an agent gets exactly the chosen functions and the user keeps their own', async () => {
  const AGENT = `did:t3n:${'2'.repeat(40)}`
  const other = { ...agentGrants(AGENT, USER)[0]! }
  let grants = [...selfGrants(USER, TENANT), other]
  const client = {
    updateMemberDelegation: async (add: typeof grants) => void grants.push(...add),
    removeMemberDelegationGrants: async ([t]: { grantee: string; contract_id: string }[]) => {
      grants = grants.filter(g => g.grantee !== t!.grantee || g.contract_id !== t!.contract_id)
    },
  }
  const session = { client, did: USER, baseUrl: '' } as unknown as Session
  const now = () => agentsIn(grants, USER, TENANT)

  await allowAgent(session, TENANT, AGENT, ['scan', 'guard-action'], { days: 7 })
  await allowAgent(session, TENANT, AGENT, ['scan'], { days: 7 })
  assert.deepEqual([now().length, now()[0]!.functions], [1, ['scan']])
  assert.ok(Math.abs(now()[0]!.expires_at! - Date.now() / 1000 - 7 * 86_400) < 5)
  await assert.rejects(allowAgent(session, TENANT, USER, ['scan']))
  await assert.rejects(allowAgent(session, TENANT, 'did:t3n:nope', ['scan']))
  await revokeAgent(session, TENANT, AGENT)
  assert.deepEqual([now(), grants.length], [[], USER_FUNCTIONS.length + 1])
})

test('the user own provider joins the permission once and replaces the one before', async () => {
  let grants = selfGrants(USER, TENANT)
  let writes = 0
  const client = {
    getMemberDelegation: async () => ({ grants }),
    // what T3N does: one row per grantee, contract and function
    updateMemberDelegation: async (add: typeof grants) => {
      writes++
      grants = [...grants.filter(g => !add.some(a => a.function === g.function)), ...add]
    },
  }
  const session = { client, did: USER, baseUrl: '' } as unknown as Session
  const hosts = () => grants.filter(g => g.function === 'safe-llm-call').map(g => g.allowed_hosts)
  await allowModelHost(session, TENANT, 'api.featherless.ai')
  assert.equal(writes, 0)
  await allowModelHost(session, TENANT, 'api.openai.com')
  await allowModelHost(session, TENANT, 'api.openai.com')
  assert.deepEqual([writes, hosts()], [1, [['api.featherless.ai', 'api.openai.com']]])
  await allowModelHost(session, TENANT, 'openrouter.ai')
  assert.deepEqual([grants.length, hosts()], [USER_FUNCTIONS.length, [['api.featherless.ai', 'openrouter.ai']]])

  const AGENT = `did:t3n:${'2'.repeat(40)}`
  const theirs = agentGrants(AGENT, TENANT, ['scan', 'safe-llm-call'], { hosts: ['api.openai.com'] })
  assert.deepEqual(agentsIn(theirs, USER, TENANT)[0]!.hosts, ['api.featherless.ai', 'api.openai.com'])
})

test('errors keep the contract code and drop node text', () => {
  const marked = toGatewayError({ message: 'x', detail: 'failed: T3N_ERROR[policy_changed]: load it again' })
  assert.deepEqual([marked.code, marked.message], ['policy_changed', 'load it again'])
  assert.equal(toGatewayError({ message: 'x', reason: 'contract:owner_only' }).code, 'owner_only')
  assert.equal(toGatewayError(new Error('internal secret text')).message.includes('secret'), false)
  assert.equal(toGatewayError({ message: 'InsufficientCredit (account=ab, required=1, available=0)' }).code, 'insufficient_credit')
  assert.equal(toGatewayError(undefined).code, 'unavailable')
})

test('usage totals hold no user', () => {
  const e = { at: 1_800_000_000, user: 'hash-a', action: 'safe_llm_call', outcome: 'ok', counts: [{ type: 'IBAN', count: 2 }] }
  const s = summarise([e, { ...e, user: 'hash-b' }, { ...e, action: 'scan', counts: [{ type: 'API_KEY', count: 1 }] }])
  assert.deepEqual([s.calls, s.users, s.redactions, s.findings], [3, 2, { IBAN: 4 }, { API_KEY: 1 }])
  assert.deepEqual(s.by_day, [{ day: '2027-01-15', calls: 3, users: 2 }])
  assert.equal(JSON.stringify(s).includes('hash-'), false)
})

test('the relay passes on only what the node needs', async () => {
  const seen: { url: string; headers: Headers }[] = []
  const send = (async (url: URL, init: RequestInit) => {
    seen.push({ url: String(url), headers: new Headers(init.headers) })
    return new Response('ok', { headers: { 'session-id': 's2', 'set-cookie': 'GCLB=abc; Path=/; HttpOnly', 'x-internal': '1' } })
  }) as unknown as typeof fetch
  const options = { nodeUrl: 'https://node.test', fetch: send }
  const post = (path: string, headers: Record<string, string> = {}, body = 'x') =>
    relay(new Request(`https://app.test/api/t3n/${path}?a=1`, { method: 'POST', body, headers }), path, options)

  const r = await post('api/rpc', { cookie: 'login=secret; GCLB=old', authorization: 'Bearer mine', 'session-id': 's1' })
  assert.equal(seen[0]!.url, 'https://node.test/api/rpc?a=1')
  assert.deepEqual([seen[0]!.headers.get('cookie'), seen[0]!.headers.get('authorization')], ['GCLB=old', null])
  assert.equal(seen[0]!.headers.get('session-id'), 's1')
  assert.deepEqual([r.headers.get('session-id'), r.headers.get('x-internal')], ['s2', null])
  assert.match(r.headers.get('set-cookie')!, /^GCLB=abc; Path=\/api\/t3n; HttpOnly/)

  assert.equal((await post('api/admin')).status, 404)
  assert.equal((await post('../api/rpc')).status, 404)
  assert.equal((await post('api/rpc', { 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await post('api/rpc', {}, 'x'.repeat(600_000))).status, 413)
  assert.equal(seen.length, 1)
  const down = (() => Promise.reject(new Error('down'))) as unknown as typeof fetch
  assert.equal((await relay(new Request('https://app.test/x'), 'status', { ...options, fetch: down })).status, 502)
})
