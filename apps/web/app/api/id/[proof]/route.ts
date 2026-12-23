import { agentCall } from '@thrue/t3n/agent'
import { GatewayError, toGatewayError } from '@thrue/t3n/call'
import { NODE_URL } from '@/lib/config'
import { allowed, sponsorConfig } from '@/lib/server/sponsor'

export const dynamic = 'force-dynamic'

// Whoever holds a proof's link may check it without signing in: the operator's server asks the gateway, and the
// enclave answers from what it stored when the proof was made.

const refuse = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status })
const ip = (request: Request) => request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'

export async function GET(request: Request, ctx: RouteContext<'/api/id/[proof]'>) {
  const { proof } = await ctx.params
  if (!/^[0-9a-f]{16}$/.test(proof)) return refuse(404, 'not_found', 'No such proof.')
  if (!(await allowed(`id-verify:${ip(request)}`, 60))) return refuse(429, 'too_many_requests', 'Too many requests. Wait a minute.')
  const config = sponsorConfig()
  if (!config) return refuse(503, 'not_sponsored', 'Proofs cannot be checked on this server.')
  const call = agentCall({ apiKey: config.apiKey, tenantDid: config.tenantDid, baseUrl: NODE_URL, timeoutMs: 30_000 })
  try {
    return Response.json({ result: await call('id-verify', { id: proof }) }, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    const error = e instanceof GatewayError ? e : toGatewayError(e)
    return refuse(error.code === 'not_found' ? 404 : 400, error.code, error.message)
  }
}
