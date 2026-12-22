'use client'
import { PrivyProvider, useLogin, useLogout, usePrivy, useWallets } from '@privy-io/react-auth'
import type { Eip1193 } from '@thrue/t3n/eth-sign'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

/** Public: Privy app ids are meant to ship in the page. Read at build time. */
const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim()

export type ConnectedWallet = { provider: Eip1193; address: string }

export type WalletLogin = {
  /** Text on the sign-in button. */
  label: string
  /** Signs the user in if needed and returns the wallet that signs for T3N. */
  connect: () => Promise<ConnectedWallet>
  disconnect: () => Promise<void>
}

/** Without Privy: the wallet the browser injects, such as MetaMask. */
const injected: WalletLogin = {
  label: 'Continue with your wallet',
  async connect() {
    const provider = (window as { ethereum?: Eip1193 }).ethereum
    if (!provider) throw new Error('No browser wallet found. Install one, such as MetaMask, and reload.')
    const [address] = (await provider.request({ method: 'eth_requestAccounts' })) as string[]
    if (!address) throw new Error('The wallet shared no account.')
    return { provider, address }
  },
  async disconnect() {},
}

const Context = createContext<WalletLogin>(injected)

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
  const { ready, authenticated, user } = usePrivy()
  const { wallets, ready: walletsReady } = useWallets()
  const { logout } = useLogout()
  const waiter = useRef<Waiter | null>(null)
  const [asked, setAsked] = useState(0)
  const fail = useCallback((message: string) => {
    waiter.current?.reject(new Error(message))
    waiter.current = null
  }, [])
  const { login } = useLogin({
    onError: code => fail(code === 'exited_auth_flow' ? 'You closed the sign-in window.' : 'The sign-in did not finish. Try again.'),
  })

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

  const connect = useCallback(
    () =>
      new Promise<ConnectedWallet>((resolve, reject) => {
        if (!ready) return reject(new Error('The sign-in is still loading. Try again in a moment.'))
        waiter.current?.reject(new Error('A newer sign-in replaced this one.'))
        waiter.current = { resolve, reject }
        setAsked(n => n + 1)
        if (!authenticated) login()
      }),
    [ready, authenticated, login],
  )

  const value = useMemo<WalletLogin>(() => ({ label: 'Sign in', connect, disconnect: logout }), [connect, logout])
  return <Context value={value}>{children}</Context>
}
