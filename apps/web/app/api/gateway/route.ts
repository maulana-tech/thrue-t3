import { agentCall } from '@thrue/t3n/agent'
import { GatewayError, toGatewayError } from '@thrue/t3n/call'
import { CHAIN_FUNCTIONS, type GatewayFunction, MODEL_FUNCTIONS, SPONSORED_FUNCTIONS } from '@thrue/t3n/names'
import { NODE_URL } from '@/lib/config'
import { allowed, readToken, sponsorConfig } from '@/lib/server/sponsor'

export const dynamic = 'force-dynamic'
// a model call can take most of a minute
export const maxDuration = 90

const MAX_BODY = 64 * 1024
// T3N limits the whole tenant per minute, so one person must not use it all. A page loads two or three calls.
const PER_MINUTE = 30

const refuse = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status })

const STATUS: Record<string, number> = { rate_limited: 429, unauthorized: 401, forbidden: 403, timeout: 504, unavailable: 502 }

/** Calls one gateway function for the signed-in person, with the sponsor's key. Body: `{ fn, input }`. */
export async function POST(request: Request) {
  const config = sponsorConfig()
  if (!config) return refuse(503, 'not_sponsored', 'This server does not call the gateway for anyone.')
  const user = await readToken(config.secret, request.headers.get('authorization'))
  if (!user) return refuse(401, 'session_expired', 'Your session ended. Sign in again.')
  const text = await request.text()
  if (text.length > MAX_BODY) return refuse(413, 'too_large', 'The request is too large.')
  let body: { fn?: unknown; input?: unknown }
  try {
    body = JSON.parse(text)
  } catch {
    return refuse(400, 'invalid_input', 'The request is not JSON.')
  }
  const fn = body.fn as GatewayFunction
  if (!(SPONSORED_FUNCTIONS as readonly string[]).includes(fn)) return refuse(400, 'invalid_input', 'Unknown function.')
  const input = body.input
  if (!input || typeof input !== 'object' || Array.isArray(input)) return refuse(400, 'invalid_input', 'The input must be an object.')
  if (!(await allowed(`gw:${user}`, PER_MINUTE)))
    return refuse(429, 'too_many_requests', 'Too many requests from you. Wait a minute and try again.')

  // a call that leaves the enclave (a model, the chain) goes through the operator's grant, which holds the hosts
  const model = MODEL_FUNCTIONS.includes(fn)
  const egress = model || CHAIN_FUNCTIONS.includes(fn)
  const call = agentCall({
    apiKey: config.apiKey,
    tenantDid: config.tenantDid,
    baseUrl: NODE_URL,
    ...(egress ? { ownerDid: config.tenantDid } : {}),
    timeoutMs: model ? 75_000 : 30_000,
    retry: { waits: model ? [] : [5_000, 15_000] },
  })
  try {
    const result = await call(fn, { ...input, for_user: user })
    return Response.json({ result }, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    const error = e instanceof GatewayError ? e : toGatewayError(e)
    return refuse(STATUS[error.code] ?? 400, error.code, error.message)
  }
}
