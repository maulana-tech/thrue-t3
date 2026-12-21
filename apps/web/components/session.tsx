'use client'
import type { AgentAccess } from '@thrue/t3n'
import type { Call } from '@thrue/t3n/call'
import type { AgentFunction } from '@thrue/t3n/names'
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react'
import { SignIn } from '@/components/sign-in'
import { previewAgents, previewCall } from '@/lib/preview'
import { errorText } from '@/lib/text'

type Eip1193 = { request: (r: { method: string; params?: unknown[] }) => Promise<unknown> }

export type SessionState = {
  did: string
  call: Call
  /** Sample data: no wallet, no network. */
  preview: boolean
  /** Gives the gateway permission to act for this user again. */
  allow: () => Promise<void>
  agents: {
    list: () => Promise<AgentAccess[]>
    allow: (did: string, functions: AgentFunction[], days: number) => Promise<void>
    revoke: (did: string) => Promise<void>
  }
  signOut: () => void
}

const Context = createContext<SessionState | null>(null)

export function useSession(): SessionState {
  const s = useContext(Context)
  if (!s) throw new Error('useSession needs SessionGate')
  return s
}

// T3N lets the permission expire after 90 days
const RENEW_AFTER_MS = 80 * 86_400_000

/**
 * Shows the sign-in page until there is a session. The session keys live in this tab's memory only, so a reload asks the
 * wallet again.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState | null>(null)
  const [step, setStep] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const signOut = useCallback(() => setSession(null), [])

  const signIn = useCallback(async () => {
    setError(null)
    try {
      setStep('Checking the gateway…')
      const config = (await (await fetch('/api/config')).json()) as { configured: boolean; tenant_did?: string }
      if (!config.configured || !config.tenant_did)
        throw new Error('The gateway is not deployed yet. You can look around with sample data.')
      const tenant = config.tenant_did
      const wallet = (window as { ethereum?: Eip1193 }).ethereum
      if (!wallet) throw new Error('No browser wallet found. Install one, such as MetaMask, and reload.')
      setStep('Waiting for your wallet…')
      const [address] = (await wallet.request({ method: 'eth_requestAccounts' })) as string[]
      if (!address) throw new Error('The wallet shared no account.')
      setStep('Verifying the enclave…')
      const { allowAgent, allowGateway, connect, gateway, listAgents, revokeAgent } = await import('@thrue/t3n')
      const s = await connect({ signer: { wallet: address }, baseUrl: `${location.origin}/api/t3n` })
      const key = `tt-allowed:${tenant}:${s.did}`
      const allow = async () => {
        await allowGateway(s, tenant)
        localStorage.setItem(key, String(Date.now()))
      }
      if (Date.now() - Number(localStorage.getItem(key) ?? 0) > RENEW_AFTER_MS) {
        setStep('Giving the gateway permission…')
        await allow()
      }
      setSession({
        did: s.did,
        call: gateway(s, tenant),
        preview: false,
        allow,
        signOut,
        agents: {
          list: () => listAgents(s, tenant),
          allow: (did, functions, days) => allowAgent(s, tenant, did, functions, days),
          revoke: did => revokeAgent(s, tenant, did),
        },
      })
    } catch (e) {
      const rejected = (e as { code?: unknown } | null)?.code === 4001
      setError(rejected ? 'You declined the request in your wallet.' : errorText(e))
    } finally {
      setStep(null)
    }
  }, [signOut])

  const openPreview = useCallback(
    () =>
      setSession({
        did: `did:t3n:${'5a'.repeat(20)}`,
        call: previewCall,
        preview: true,
        allow: async () => {},
        signOut,
        agents: { list: async () => previewAgents, allow: async () => {}, revoke: async () => {} },
      }),
    [signOut],
  )

  const value = useMemo(() => session, [session])
  if (!value) return <SignIn step={step} error={error} onSignIn={signIn} onPreview={openPreview} />
  return <Context value={value}>{children}</Context>
}
