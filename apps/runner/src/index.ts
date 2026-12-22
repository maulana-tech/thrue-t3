// Cloudflare Worker entry. The cron trigger in wrangler.toml calls `scheduled`; `fetch` answers a health check only.
import { agentCall } from '@thrue/t3n/agent'
import { owners, runAll, summary } from './run.ts'

type Env = { AGENT_API_KEY?: string; TENANT_DID?: string; OWNER_DIDS?: string; T3N_NODE_URL?: string }
type Ctx = { waitUntil(p: Promise<unknown>): void }

async function tick(env: Env): Promise<void> {
  if (!env.AGENT_API_KEY || !env.TENANT_DID) {
    console.error('thrue-runner: set AGENT_API_KEY (secret) and TENANT_DID')
    return
  }
  const apiKey = env.AGENT_API_KEY
  const tenantDid = env.TENANT_DID
  const base = env.T3N_NODE_URL ? { baseUrl: env.T3N_NODE_URL } : {}
  // a tick is every five minutes: a rate-limited call waits for the next tick instead of retrying inside this one
  const results = await runAll(
    owner => agentCall({ apiKey, tenantDid, ownerDid: owner, ...base, retry: { waits: [] } }),
    owners(env.OWNER_DIDS),
  )
  for (const r of results) (r.error ? console.warn : console.log)(`thrue-runner ${summary(r)}`)
}

export default {
  async scheduled(_event: unknown, env: Env, ctx: Ctx) {
    ctx.waitUntil(tick(env))
  },
  async fetch(request: Request) {
    return new URL(request.url).pathname === '/health' ? new Response('ok') : new Response('Not found', { status: 404 })
  },
}
