// The sponsored mode: people sign in to this app (Privy, or a wallet signature) and this server calls the gateway for
// them with the sponsor agent's API key, so they need no T3N account and no credits. The contract keeps each person's
// data under an id derived here, and accepts that id only from the sponsor. Server-only: it reads secrets.
import 'server-only'
import { secp256k1 } from '@noble/curves/secp256k1'
import { keccak_256 } from '@noble/hashes/sha3'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { WALLET_MESSAGE } from '@/lib/sign-in-message'

const enc = new TextEncoder()
const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
const b64url = (b: Uint8Array) => Buffer.from(b).toString('base64url')

export type SponsorConfig = {
  apiKey: string
  tenantDid: string
  secret: string
  privyAppId?: string
  hosts: string[]
  /** Trial agents by DID hex: each trial user is given one, so their calls are billed to a T3N DID of their own. */
  pool: Map<string, string>
}

/** THRUE_AGENT_POOL: `{"<40 hex>": "<agent key>", …}`, from `pnpm t3n agents`. Anything else is an empty pool. */
function readPool(text: string | undefined): Map<string, string> {
  try {
    const v = JSON.parse(text ?? '{}') as Record<string, unknown>
    return new Map(
      Object.entries(v).filter((e): e is [string, string] => /^[0-9a-f]{40}$/.test(e[0]) && typeof e[1] === 'string' && !!e[1]),
    )
  } catch {
    return new Map()
  }
}

/** Null when the server is not set up for sponsored sign-in. */
export function sponsorConfig(): SponsorConfig | null {
  const apiKey = process.env.THRUE_SPONSOR_API_KEY?.trim()
  const tenantDid = process.env.THRUE_TENANT_DID?.trim()
  const secret = process.env.THRUE_SESSION_SECRET?.trim()
  if (!apiKey || !tenantDid || !secret || secret.length < 32) return null
  const privyAppId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim() || undefined
  const hosts = (process.env.THRUE_SPONSOR_HOSTS ?? '')
    .split(',')
    .map(h => h.trim())
    .filter(Boolean)
  return { apiKey, tenantDid, secret, privyAppId, hosts, pool: readPool(process.env.THRUE_AGENT_POOL) }
}

async function sha256(text: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)))
}

/** The id the contract stores a person's data under: 20 bytes, so the login name itself never reaches T3N. */
export async function userId(kind: 'privy' | 'wallet', subject: string) {
  return hex((await sha256(`thrue-user:${kind}:${subject}`)).slice(0, 20))
}

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)))
}

// short, because the app renews it by itself when it ends; THRUE_SESSION_SECONDS changes it, for tests
const SESSION_SECONDS = Math.max(60, Number(process.env.THRUE_SESSION_SECONDS) || 2 * 3600)

/**
 * A session token: `<user>.<agent>.<expiry>.<mac>`, where `agent` is the user's trial agent as 40 hex, or `0` for none.
 * It names no person, only the derived id.
 */
export async function issueToken(secret: string, user: string, agent?: string) {
  const body = `${user}.${agent ?? '0'}.${Math.floor(Date.now() / 1000) + SESSION_SECONDS}`
  return { token: `${body}.${b64url(await hmac(secret, body))}`, expiresIn: SESSION_SECONDS }
}

export async function readToken(secret: string, header: string | null): Promise<{ user: string; agent?: string } | null> {
  const token = header?.match(/^Bearer ([0-9a-f]{40}\.(?:[0-9a-f]{40}|0)\.\d+\.[\w-]+)$/)?.[1]
  if (!token) return null
  const [user, agent, exp, mac] = token.split('.') as [string, string, string, string]
  const want = b64url(await hmac(secret, `${user}.${agent}.${exp}`))
  // compare in constant time for strings of equal length
  if (want.length !== mac.length) return null
  let diff = 0
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ mac.charCodeAt(i)
  if (diff !== 0 || Number(exp) < Date.now() / 1000) return null
  return agent === '0' ? { user } : { user, agent }
}

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined

/** The Privy user behind an access token, or null. */
export async function privyUser(appId: string, token: string): Promise<string | null> {
  // where Privy's own server SDK reads the app's keys
  jwks ??= createRemoteJWKSet(new URL(`https://api.privy.io/v1/apps/${appId}/jwks.json`), { headers: { 'privy-app-id': appId } })
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: 'privy.io', audience: appId })
    return typeof payload.sub === 'string' && payload.sub ? payload.sub : null
  } catch {
    return null
  }
}

/** The address that signed `message` with `personal_sign`, if the message is ours, recent and for this domain. */
export function walletUser(message: string, signature: string, domain: string): string | null {
  const m = WALLET_MESSAGE.exec(message)
  if (!m || m[1] !== domain) return null
  const age = Date.now() - Date.parse(m[3]!)
  if (!(age > -60_000 && age < 5 * 60_000)) return null
  const sig = /^0x([0-9a-fA-F]{128})([0-9a-fA-F]{2})$/.exec(signature)
  if (!sig) return null
  const v = Number.parseInt(sig[2]!, 16)
  const recovery = v >= 27 ? v - 27 : v
  if (recovery !== 0 && recovery !== 1) return null
  const bytes = enc.encode(message)
  const digest = keccak_256(new Uint8Array([...enc.encode(`\x19Ethereum Signed Message:\n${bytes.length}`), ...bytes]))
  try {
    const point = secp256k1.Signature.fromCompact(sig[1]!).addRecoveryBit(recovery).recoverPublicKey(digest)
    const address = `0x${hex(keccak_256(point.toRawBytes(false).slice(1)).slice(-20))}`
    return address === m[2] ? address : null
  } catch {
    return null
  }
}

// Fixed one-minute windows. With Upstash set, every server instance shares the count; without it each instance keeps
// its own, which is enough for one instance but not a real limit on a busy deployment.
const local = new Map<string, { n: number; until: number }>()

export async function allowed(key: string, perMinute: number): Promise<boolean> {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim()
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim()
  const window = Math.floor(Date.now() / 60_000)
  if (url && token) {
    const k = `tt-rl:${key}:${window}`
    const res = await fetch(`${url}/pipeline`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify([
        ['INCR', k],
        ['EXPIRE', k, '90'],
      ]),
      signal: AbortSignal.timeout(3000),
    }).catch(() => null)
    const n = res?.ok ? ((await res.json()) as [{ result?: number }])[0]?.result : undefined
    if (typeof n === 'number') return n <= perMinute
    // the store is down: fall through to this instance's own count rather than stop everyone
  }
  const now = Date.now()
  const row = local.get(key)
  if (!row || row.until <= now) {
    if (local.size > 10_000) local.clear()
    local.set(key, { n: 1, until: (window + 1) * 60_000 })
    return true
  }
  row.n++
  return row.n <= perMinute
}
