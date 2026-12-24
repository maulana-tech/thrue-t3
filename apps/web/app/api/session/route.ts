import { agentCall } from '@thrue/t3n/agent'
import { NODE_URL } from '@/lib/config'
import { allowed, issueToken, privyUser, type SponsorConfig, sponsorConfig, userId, walletUser } from '@/lib/server/sponsor'

export const dynamic = 'force-dynamic'

type Proof = { privy_token?: unknown; message?: unknown; signature?: unknown }

const refuse = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status })

/** Trades a Privy access token, or a wallet's signed sign-in message, for a session token of this server. */
export async function POST(request: Request) {
  const config = sponsorConfig()
  if (!config) return refuse(503, 'not_sponsored', 'This server does not sign people in by itself. Use your T3N wallet.')
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (!(await allowed(`session:${ip}`, 10))) return refuse(429, 'rate_limited', 'Too many sign-ins. Try again in a minute.')
  const proof = (await request.json().catch(() => ({}))) as Proof
  let user: string | null = null
  if (typeof proof.privy_token === 'string' && config.privyAppId) {
    const sub = await privyUser(config.privyAppId, proof.privy_token)
    user = sub && (await userId('privy', sub))
  } else if (typeof proof.message === 'string' && typeof proof.signature === 'string') {
    // the host the browser used, which is what it put in the message; behind Vercel that is x-forwarded-host
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host
    const address = walletUser(proof.message, proof.signature, host)
    user = address && (await userId('wallet', address))
  }
  if (!user) return refuse(401, 'sign_in_failed', 'The sign-in could not be checked. Sign in again.')
  const agent = await trialAgent(config, user)
  const { token, expiresIn } = await issueToken(config.secret, user, agent)
  return Response.json(
    { token, expires_in: expiresIn, user: `did:t3n:ff${user}`, ...(agent ? { agent: `did:t3n:${agent}` } : {}) },
    { headers: { 'cache-control': 'no-store' } },
  )
}

/**
 * The user's own trial agent, as 40 hex: the enclave gives one from the pool the first time and the same one after.
 * Without one, because the pool is empty or used up or T3N did not answer, the server's own agent carries the calls.
 */
async function trialAgent(config: SponsorConfig, user: string): Promise<string | undefined> {
  if (!config.pool.size) return undefined
  try {
    const call = agentCall({ apiKey: config.apiKey, tenantDid: config.tenantDid, baseUrl: NODE_URL, timeoutMs: 20_000 })
    const { agent } = await call<{ agent: string | null }>('user-agent', { user })
    const hex = agent?.match(/^did:t3n:([0-9a-f]{40})$/)?.[1]
    return hex && config.pool.has(hex) ? hex : undefined
  } catch {
    return undefined
  }
}
