'use client'
import { KeyRoundIcon, LoaderIcon, WalletIcon } from 'lucide-react'
import Link from 'next/link'
import { type FormEvent, useState } from 'react'
import { Banner } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { errorText } from '@/lib/text'
import { browserWallet } from '@/lib/wallet'

const KEY = /^(0x)?[0-9a-fA-F]{64}$/

/** From the trial: connect a T3N wallet, with the browser wallet or a T3N key, without signing out. */
export function ConnectWallet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { connectWallet } = useSession()
  const [busy, setBusy] = useState<'browser' | 'key' | null>(null)
  const [key, setKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const run = async (how: 'browser' | { key: string }) => {
    if (!connectWallet) return
    setError(null)
    setBusy(how === 'browser' ? 'browser' : 'key')
    try {
      await connectWallet(how)
      setKey('')
      onOpenChange(false)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(null)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const k = key.trim()
    if (!KEY.test(k)) return setError('A T3N key is 64 hex characters, with or without 0x.')
    void run({ key: k.startsWith('0x') ? k : `0x${k}` })
  }
  return (
    <Dialog
      open={open}
      onOpenChange={o => !busy && onOpenChange(o)}
      title="Connect your T3N wallet"
      description="Your own T3N account: every call is signed by it and paid from its own credits."
      className="max-w-lg"
    >
      <div className="grid gap-5">
        <div className="grid gap-1.5">
          <Button onClick={() => void run('browser')} disabled={!!busy || !browserWallet()}>
            {busy === 'browser' ? <LoaderIcon className="animate-spin" /> : <WalletIcon />}
            Use my browser wallet
          </Button>
          <p className="text-xs text-muted-foreground">
            MetaMask or another wallet that holds your T3N account.{!browserWallet() && ' None was found in this browser.'}
          </p>
        </div>
        <form onSubmit={submit} className="grid gap-1.5">
          <label htmlFor="t3n-key" className="text-sm font-medium">
            Or paste your T3N key
          </label>
          <div className="flex gap-2">
            <input
              id="t3n-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              onChange={e => setKey(e.target.value)}
              placeholder="0x…"
              className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 font-mono text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
              disabled={!!busy}
            />
            <Button type="submit" variant="outline" disabled={!!busy || !key.trim()}>
              {busy === 'key' ? <LoaderIcon className="animate-spin" /> : <KeyRoundIcon />}
              Connect
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            The key stays in this tab's memory to sign your calls. It is never sent to Thrue-T3's server and never stored, so a reload asks
            for it again. Use a testnet key only.
          </p>
        </form>
        {error && (
          <Banner tone="bad" role="alert">
            {error}
          </Banner>
        )}
        <p className="text-xs text-muted-foreground">
          Your wallet is its own account: what you saved on the trial stays on the trial, and you can go back to it. No T3N wallet yet?{' '}
          <Link href="/docs/own-wallet" className="underline underline-offset-4">
            Claim free test credits
          </Link>
          .
        </p>
      </div>
    </Dialog>
  )
}
