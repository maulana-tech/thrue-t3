'use client'
import { PrivyProvider, useLogin, useLogout, usePrivy, useWallets } from '@privy-io/react-auth'
import type { Eip1193 } from '@thrue/t3n/eth-sign'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { walletMessage } from '@/lib/sign-in-message'

/** Public: Privy app ids are meant to ship in the page. Read at build time. */
const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim()

export type ConnectedWallet = { provider: Eip1193; address: string }

/** What this app's own server checks to sign someone in (sponsored mode). */
export type SignInProof = { privy_token: string } | { message: string; signature: string }

export type WalletLogin = {
  /** Text on the sign-in button. */
  label: string
  /** Signs the person in if needed and returns proof of who they are, for this app's server. */
  proof: () => Promise<SignInProof>
  /** Signs the user in if needed and returns the wallet that signs for T3N. */
  connect: () => Promise<ConnectedWallet>
  disconnect: () => Promise<void>
}

/**
 * The wallet the browser injects, such as MetaMask. Without Privy it is the only way in; with Privy it is still the one
 * for an own T3N wallet, since a wallet Privy makes for an e-mail address has no T3N credits.
 */
export const browserWallet: WalletLogin = {
  label: 'Continue with your wallet',
  async connect() {
    const provider = (window as { ethereum?: Eip1193 }).ethereum
    if (!provider) throw new Error('No browser wallet found. Install one, such as MetaMask, and reload.')
    const [address] = (await provider.request({ method: 'eth_requestAccounts' })) as string[]
    if (!address) throw new Error('The wallet shared no account.')
    return { provider, address }
  },
  async proof() {
    const { provider, address } = await browserWallet.connect()
    const message = walletMessage(location.host, address, new Date())
    const payload = `0x${Array.from(new TextEncoder().encode(message), b => b.toString(16).padStart(2, '0')).join('')}`
    const signature = await provider.request({ method: 'personal_sign', params: [payload, address] })
    if (typeof signature !== 'string') throw new Error('The wallet returned no signature')
    return { message, signature }
  },
  async disconnect() {},
}

const Context = createContext<WalletLogin>(browserWallet)

export const useWalletLogin = () => useContext(Context)

export function WalletLoginProvider({ children }: { children: ReactNode }) {
  if (!PRIVY_APP_ID) return children
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        loginMethods: ['email', 'google', 'passkey', 'wallet'],
        appearance: {
          theme: 'light',
          accentColor: '#0647b3',
          landingHeader: 'Sign in to Thrue-Term',
          loginMessage: 'With e-mail, Google, a passkey or your own wallet.',
          walletChainType: 'ethereum-only',
        },
        // people who sign in without a wallet get one, held by Privy; its key never reaches this app
        embeddedWallets: { ethereum: { createOnLogin: 'users-without-wallets' }, solana: { createOnLogin: 'off' } },
      }}
    >
      <PrivyLogin>{children}</PrivyLogin>
    </PrivyProvider>
  )
}

type Waiter = { resolve: (w: ConnectedWallet) => void; reject: (e: Error) => void }

function PrivyLogin({ children }: { children: ReactNode }) {
  const { ready, authenticated, user, getAccessToken } = usePrivy()
  const { wallets, ready: walletsReady } = useWallets()
  const { logout } = useLogout()
  const waiter = useRef<Waiter | null>(null)
  const signedIn = useRef<{ resolve: () => void; reject: (e: Error) => void } | null>(null)
  const [asked, setAsked] = useState(0)
  const fail = useCallback((message: string) => {
    waiter.current?.reject(new Error(message))
    waiter.current = null
    signedIn.current?.reject(new Error(message))
    signedIn.current = null
  }, [])
  const { login } = useLogin({
    onError: code => fail(code === 'exited_auth_flow' ? 'You closed the sign-in window.' : 'The sign-in did not finish. Try again.'),
  })
  // a click can come before Privy has loaded: wait for it, and then use what it has, not what it had at the click
  const latest = useRef({ ready, authenticated, login, getAccessToken })
  latest.current = { ready, authenticated, login, getAccessToken }
  const whenReady = useCallback(async () => {
    for (let waited = 0; !latest.current.ready; waited += 200) {
      if (waited > 20_000) throw new Error('The sign-in did not load. Check your connection and reload the page.')
      await new Promise(r => setTimeout(r, 200))
    }
    return latest.current
  }, [])

  // the wallet the person signed in with; a new e-mail or Google account has only the one Privy made
  const primary = user?.wallet?.address?.toLowerCase()
  const wallet = wallets.find(w => w.address.toLowerCase() === primary) ?? wallets[0]

  useEffect(() => {
    if (!asked || !waiter.current || !authenticated || !walletsReady || !wallet) return
    const w = waiter.current
    waiter.current = null
    wallet.getEthereumProvider().then(
      provider => w.resolve({ provider: provider as Eip1193, address: wallet.address }),
      () => w.reject(new Error('The wallet could not be opened.')),
    )
  }, [asked, authenticated, walletsReady, wallet])

  const connect = useCallback(async () => {
    const now = await whenReady()
    return new Promise<ConnectedWallet>((resolve, reject) => {
      waiter.current?.reject(new Error('A newer sign-in replaced this one.'))
      waiter.current = { resolve, reject }
      setAsked(n => n + 1)
      if (!now.authenticated) now.login()
    })
  }, [whenReady])

  useEffect(() => {
    if (!authenticated || !signedIn.current) return
    signedIn.current.resolve()
    signedIn.current = null
  }, [authenticated])

  // for this app's server: Privy's own access token, so no wallet signature is needed
  const proof = useCallback(async (): Promise<SignInProof> => {
    const now = await whenReady()
    if (!now.authenticated)
      await new Promise<void>((resolve, reject) => {
        signedIn.current?.reject(new Error('A newer sign-in replaced this one.'))
        signedIn.current = { resolve, reject }
        now.login()
      })
    const token = await latest.current.getAccessToken()
    if (!token) throw new Error('The sign-in did not finish. Try again.')
    return { privy_token: token }
  }, [whenReady])

  const value = useMemo<WalletLogin>(() => ({ label: 'Sign in', connect, proof, disconnect: logout }), [connect, proof, logout])
  return <Context value={value}>{children}</Context>
}
