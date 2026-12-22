import { agentCall } from '@thrue/t3n/agent'
import { GatewayError, toGatewayError } from '@thrue/t3n/call'
import { NODE_URL } from '@/lib/config'
import { allowed, sponsorConfig } from '@/lib/server/sponsor'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// The payer is not signed in: the operator's server asks the gateway, and the enclave reads the transfer from the
// chain itself, so nothing said here can mark a payment paid.

const refuse = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status })
const STATUS: Record<string, number> = { not_found: 404, rate_limited: 429, timeout: 504, unavailable: 502, tx_already_used: 409 }
const ip = (request: Request) => request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'

async function run(fn: 'link-get' | 'link-pay', input: Record<string, unknown>) {
  const config = sponsorConfig()
  if (!config) return refuse(503, 'not_sponsored', 'Payment links are not set up on this server.')
  const call = agentCall({
    apiKey: config.apiKey,
    tenantDid: config.tenantDid,
    baseUrl: NODE_URL,
    // reading the chain needs the operator's grant, which holds the chain's host
    ...(fn === 'link-pay' ? { ownerDid: config.tenantDid } : {}),
    timeoutMs: 30_000,
    retry: { waits: [3_000, 10_000] },
  })
  try {
    return Response.json({ result: await call(fn, input) }, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    const error = e instanceof GatewayError ? e : toGatewayError(e)
    return refuse(STATUS[error.code] ?? 400, error.code, error.message)
  }
}

const CODE = /^[a-z0-9][a-z0-9-]{3,31}$/

export async function GET(request: Request, ctx: RouteContext<'/api/links/[code]'>) {
  const { code } = await ctx.params
  if (!CODE.test(code)) return refuse(404, 'not_found', 'No such link.')
  if (!(await allowed(`link-get:${ip(request)}`, 60))) return refuse(429, 'too_many_requests', 'Too many requests. Wait a minute.')
  return run('link-get', { code })
}

/** Body: `{ tx }`, the hash of the transfer. */
export async function POST(request: Request, ctx: RouteContext<'/api/links/[code]'>) {
  const { code } = await ctx.params
  if (!CODE.test(code)) return refuse(404, 'not_found', 'No such link.')
  if (!(await allowed(`link-pay:${ip(request)}`, 20))) return refuse(429, 'too_many_requests', 'Too many requests. Wait a minute.')
  let tx: unknown
  try {
    tx = (await request.json())?.tx
  } catch {
    return refuse(400, 'invalid_input', 'The request is not JSON.')
  }
  if (typeof tx !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(tx)) return refuse(400, 'invalid_input', 'That is not a transaction hash.')
  return run('link-pay', { code, tx })
}
