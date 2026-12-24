'use client'
import type { AgentAccess, Signer } from '@thrue/t3n'
import { type Call, GatewayError } from '@thrue/t3n/call'
import type { AgentFunction } from '@thrue/t3n/names'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { SignIn } from '@/components/sign-in'
import { browserWallet, type SignInProof, useWalletLogin } from '@/components/wallet-login'
import { loadModel, type ModelChoice, saveModel } from '@/lib/model'
import { previewAgents, previewCall } from '@/lib/preview'
import { errorText } from '@/lib/text'

export type SessionState = {
  did: string
  call: Call
  /** Sample data: no wallet, no network. */
  preview: boolean
  /** Signed in to this app's server, which calls the gateway for the person and pays for it. */
  sponsored: boolean
  /** On the trial: the T3N agent given to this person, whose own credits pay for their calls. */
  trialAgent?: string
  /**
   * From the trial, connect a T3N wallet without signing out: the browser wallet, or a T3N key that stays in this tab's
   * memory. The wallet is its own account; the trial account stays as it was, and `backToTrial` returns to it.
   */
  connectWallet?: (how: 'browser' | { key: string }) => Promise<void>
  /** On a wallet connected from the trial: go back to the trial account. */
  backToTrial?: () => void
  /** Gives the gateway permission to act for this user again. */
  allow: (modelHost?: string) => Promise<void>
  /** Lets the gateway reach the user's own model provider. */
  allowModelHost: (host: string) => Promise<void>
  agents: {
    list: () => Promise<AgentAccess[]>
    allow: (did: string, functions: AgentFunction[], options: { days: number; hosts: string[] }) => Promise<void>
    revoke: (did: string) => Promise<void>
  }
  signOut: () => void
  /** The user's own provider, or null for the built-in one. */
  model: ModelChoice | null
  setModel: (m: ModelChoice | null) => void
}

type Connection = Omit<SessionState, 'model' | 'setModel'>

const Context = createContext<SessionState | null>(null)

export function useSession(): SessionState {
  const s = useContext(Context)
  if (!s) throw new Error('useSession needs SessionGate')
  return s
}

// T3N lets the permission expire after 90 days
const RENEW_AFTER_MS = 80 * 86_400_000

type Config = { configured: boolean; tenant_did?: string; sponsored?: boolean; sponsor_hosts?: string[] }

async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }).catch(() => null)
  const json = (await res?.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null
  if (!res?.ok || !json)
    throw new GatewayError(json?.error?.code ?? 'unavailable', json?.error?.message ?? 'The server could not be reached.')
  return json as T
}

/** A sponsored session: this server's token for one person. Kept in sessionStorage, so a reload keeps it. */
type Stored = { token: string; user: string; agent?: string; tenant: string; expires_at: number }

const STORE = 'tt-sponsored-session'
// renew a little early, so a call does not start with a token that ends on the way
const MARGIN_MS = 60_000

function loadStored(tenant: string): Stored | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(STORE) ?? 'null') as Stored | null
    return s && s.tenant === tenant && typeof s.token === 'string' ? s : null
  } catch {
    return null
  }
}

async function startSession(proof: SignInProof, tenant: string): Promise<Stored> {
  const r = await post<{ token: string; user: string; agent?: string; expires_in: number }>('/api/session', proof)
  const stored = { token: r.token, user: r.user, agent: r.agent, tenant, expires_at: Date.now() + r.expires_in * 1000 }
  sessionStorage.setItem(STORE, JSON.stringify(stored))
  return stored
}

/**
 * The gateway through this app's server: it checks the session, and calls T3N for the person with the sponsor's key.
 * When the session has ended, it signs in again once and resends the call: with Privy nobody notices, and a wallet asks
 * for one signature. Calls that run at the same time share one renewal.
 */
function serverCall(first: Stored, renew: () => Promise<Stored>): Call {
  let current = first
  let renewing: Promise<Stored> | null = null
  const fresh = () => {
    renewing ??= renew().then(
      s => {
        current = s
        renewing = null
        return s
      },
      e => {
        renewing = null
        throw e
      },
    )
    return renewing
  }
  return async <T,>(fn: string, input: Record<string, unknown>) => {
    if (current.expires_at - MARGIN_MS < Date.now()) await fresh()
    try {
      return (await post<{ result: T }>('/api/gateway', { fn, input }, current.token)).result
    } catch (e) {
      if (!(e instanceof GatewayError) || e.code !== 'session_expired') throw e
      await fresh()
      return (await post<{ result: T }>('/api/gateway', { fn, input }, current.token)).result
    }
  }
}

/** A session the person's own T3N wallet signs: every call is theirs, and paid from their own credits. */
async function ownSession(signer: Signer, tenant: string, setStep: (s: string | null) => void, signOut: () => void): Promise<Connection> {
  setStep('Verifying the enclave…')
  const { allowAgent, allowGateway, allowModelHost, connect, gateway, listAgents, revokeAgent } = await import('@thrue/t3n')
  const s = await connect({ signer, baseUrl: `${location.origin}/api/t3n` })
  // the version goes up when the permission changes shape (v6: only the functions that leave the enclave), so everyone gives it once more
  const key = `tt-allowed-v6:${tenant}:${s.did}`
  const allow = async (modelHost?: string) => {
    await allowGateway(s, tenant, modelHost ? [modelHost] : [])
    localStorage.setItem(key, String(Date.now()))
  }
  if (Date.now() - Number(localStorage.getItem(key) ?? 0) > RENEW_AFTER_MS) {
    setStep('Giving the gateway permission…')
    await allow()
  }
  return {
    did: s.did,
    call: gateway(s, tenant),
    preview: false,
    sponsored: false,
    allow,
    allowModelHost: host => allowModelHost(s, tenant, host),
    signOut,
    agents: {
      list: () => listAgents(s, tenant),
      allow: (did, functions, options) => allowAgent(s, tenant, did, functions, options),
      revoke: did => revokeAgent(s, tenant, did),
    },
  }
}

/** What went wrong while connecting a wallet, for the person. */
function walletError(e: unknown): string {
  const code = (e as { code?: unknown } | null)?.code
  return code === 4001
    ? 'You declined the request in your wallet.'
    : code === 'insufficient_credit'
      ? 'This wallet has no T3N test credits yet. Claim them for free, then try again.'
      : errorText(e)
}

/**
 * Shows the sign-in page until there is a session. A sponsored session lasts through a reload of this tab; a T3N wallet
 * session lives in the tab's memory only, so a reload asks the wallet again.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Connection | null>(null)
  const [model, setModelState] = useState<ModelChoice | null>(null)
  const [step, setStep] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const login = useWalletLogin()
  // a call renews with the newest login, not the one there was when the session began
  const loginRef = useRef(login)
  loginRef.current = login
  const signOut = useCallback(() => {
    sessionStorage.removeItem(STORE)
    setSession(null)
    setModelState(null)
    void login.disconnect()
  }, [login])

  const sponsoredSession = useCallback(
    (config: Config, stored: Stored): Connection => {
      const hosts = config.sponsor_hosts ?? []
      const renew = async () => startSession(await loginRef.current.proof(), stored.tenant)
      return {
        did: stored.user,
        call: serverCall(stored, renew),
        preview: false,
        sponsored: true,
        trialAgent: stored.agent,
        connectWallet: async how => {
          const signer: Signer = how === 'browser' ? await browserWallet.connect() : { key: how.key }
          const own = await ownSession(signer, stored.tenant, () => {}, signOut).catch(e => {
            throw new Error(walletError(e))
          })
          // the trial's token stays in this tab, so the trial account is one click away
          const trial = sponsoredRef.current(config, stored)
          setModelState(loadModel(own.did))
          setSession({
            ...own,
            backToTrial: () => {
              setModelState(loadModel(stored.user))
              setSession(trial)
            },
          })
        },
        allow: async () => {},
        allowModelHost: async host => {
          if (!hosts.includes(host)) throw new GatewayError('host_not_offered', 'This server cannot reach that host')
        },
        signOut,
        agents: {
          list: async () => [],
          allow: async () => {
            throw new GatewayError('needs_wallet', 'Agents need a T3N account')
          },
          revoke: async () => {},
        },
      }
    },
    [signOut],
  )
  const sponsoredRef = useRef(sponsoredSession)
  sponsoredRef.current = sponsoredSession

  // a reload: pick up the sponsored session this tab already has, without asking again
  const [restoring, setRestoring] = useState(true)
  const [sponsoredServer, setSponsoredServer] = useState(false)
  useEffect(() => {
    let live = true
    fetch('/api/config')
      .then(r => r.json() as Promise<Config>)
      .then(config => {
        if (!live) return
        setSponsoredServer(Boolean(config.sponsored))
        if (!sessionStorage.getItem(STORE)) return
        const stored = config.sponsored && config.tenant_did ? loadStored(config.tenant_did) : null
        if (stored) {
          setModelState(loadModel(stored.user))
          setSession(sponsoredSession(config, stored))
        } else sessionStorage.removeItem(STORE)
      })
      .catch(() => {})
      .finally(() => live && setRestoring(false))
    return () => {
      live = false
    }
  }, [sponsoredSession])

  /** `trial`: this server signs the person in and pays (sponsored). Otherwise their own T3N wallet signs every call. */
  const signIn = useCallback(
    async (trial = false) => {
      setError(null)
      try {
        setStep('Checking the gateway…')
        const config = (await (await fetch('/api/config')).json()) as Config
        if (!config.configured || !config.tenant_did)
          throw new Error('The gateway is not deployed yet. You can look around with sample data.')
        const tenant = config.tenant_did
        if (trial && config.sponsored) {
          setStep('Waiting for your sign-in…')
          const proof = await login.proof()
          setStep('Signing you in…')
          const stored = await startSession(proof, tenant)
          setModelState(loadModel(stored.user))
          setSession(sponsoredSession(config, stored))
          return
        }
        setStep('Waiting for your wallet…')
        // an own T3N wallet is one the person imported into their browser wallet, never one made for an e-mail address
        const own = await ownSession(await browserWallet.connect(), tenant, setStep, signOut)
        setModelState(loadModel(own.did))
        setSession(own)
      } catch (e) {
        setError(walletError(e))
      } finally {
        setStep(null)
      }
    },
    [signOut, login, sponsoredSession],
  )

  const openPreview = useCallback(
    () =>
      setSession({
        did: `did:t3n:${'5a'.repeat(20)}`,
        call: previewCall,
        preview: true,
        sponsored: false,
        allow: async () => {},
        allowModelHost: async () => {},
        signOut,
        agents: { list: async () => previewAgents, allow: async () => {}, revoke: async () => {} },
      }),
    [signOut],
  )

  const value = useMemo<SessionState | null>(
    () =>
      session && {
        ...session,
        model,
        setModel: m => {
          setModelState(m)
          if (!session.preview) saveModel(session.did, m)
        },
      },
    [session, model],
  )
  if (!value)
    return (
      <SignIn
        step={restoring ? 'Restoring your session…' : step}
        error={error}
        label={login.label}
        sponsored={sponsoredServer}
        onSignIn={() => signIn(false)}
        onTrial={() => signIn(true)}
        onPreview={openPreview}
      />
    )
  return <Context value={value}>{children}</Context>
}
