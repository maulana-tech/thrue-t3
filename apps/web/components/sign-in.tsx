'use client'
import { EyeIcon, LoaderIcon, LogInIcon, WalletIcon } from 'lucide-react'
import Link from 'next/link'
import { Banner, MonoLabel, PixelBand, Wordmark } from '@/components/pieces'
import { ThemeToggle } from '@/components/theme'
import { Button } from '@/components/ui/button'

export function SignIn({
  step,
  error,
  sponsored,
  onSignIn,
  onTrial,
  onPreview,
}: {
  step: string | null
  error: string | null
  /** Kept for the wallet provider's own label; the buttons here name what each way in does. */
  label?: string
  /** This server can also sign people in and pay for their calls, as a trial without a T3N wallet. */
  sponsored: boolean
  onSignIn: () => void
  onTrial: () => void
  onPreview: () => void
}) {
  const busy = step !== null
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <aside className="theme-light relative hidden flex-col bg-cobalt text-white lg:flex">
        <div className="p-6">
          <Link href="/" aria-label="Thrue-T3 home">
            <Wordmark />
          </Link>
        </div>
        <div className="mt-auto px-6 pb-10">
          <MonoLabel className="text-white/80">Three guards, one enclave</MonoLabel>
          <p className="mt-5 max-w-lg text-6xl leading-[0.98] font-normal tracking-[-0.02em]">Your wallet is your account.</p>
          <p className="mt-6 max-w-sm text-white/75">
            Your T3N wallet signs every call, so your usage is yours. There is no password, and our server holds no key that can open your
            data.
          </p>
        </div>
        <PixelBand seed={3} rows={4} cols={20} />
      </aside>

      <main className="relative flex flex-col justify-center px-4 py-12 sm:px-10">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <div className="mb-10 lg:hidden">
          <Link href="/" aria-label="Thrue-T3 home">
            <Wordmark />
          </Link>
        </div>
        <div className="w-full max-w-md sm:mx-auto">
          <h1 className="text-4xl font-normal tracking-[-0.02em]">Sign in</h1>
          <p className="mt-2 mb-8 text-sm text-muted-foreground">
            {sponsored
              ? 'Sign in with e-mail, Google or any wallet. Inside, connect your T3N wallet when you have one; until then Thrue-T3 gives you a T3N agent of your own and pays for it.'
              : 'You sign one message with your T3N wallet. This tab then encrypts everything for the enclave before it leaves your browser.'}
          </p>
          <div className="grid gap-3">
            <Button size="lg" onClick={sponsored ? onTrial : onSignIn} disabled={busy}>
              {busy ? <LoaderIcon className="animate-spin" /> : sponsored ? <LogInIcon /> : <WalletIcon />}
              {step ?? (sponsored ? 'Sign in' : 'Sign in with your T3N wallet')}
            </Button>
            {!sponsored && (
              <p className="text-sm">
                No T3N wallet yet?{' '}
                <Link href="/docs/own-wallet" className="text-primary underline underline-offset-4">
                  Claim free test credits, about two minutes
                </Link>
              </p>
            )}
          </div>
          {error && (
            <Banner tone="bad" role="alert" className="mt-5">
              {error}
            </Banner>
          )}

          <div className="my-8 flex items-center gap-3 font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
            <span className="h-px flex-1 bg-border" />
            or
            <span className="h-px flex-1 bg-border" />
          </div>

          <div className="grid gap-3">
            {sponsored && (
              <div className="grid gap-1.5">
                <Button size="lg" variant="outline" onClick={onSignIn} disabled={busy}>
                  <WalletIcon />
                  Sign in with your T3N wallet only
                </Button>
                <p className="text-xs text-muted-foreground">
                  No e-mail, no Thrue-T3 account: your browser wallet signs every call.{' '}
                  <Link href="/docs/own-wallet" className="underline underline-offset-4">
                    Get one free
                  </Link>
                </p>
              </div>
            )}
            <Button size="lg" variant="ghost" onClick={onPreview} disabled={busy}>
              <EyeIcon />
              Look around with sample data
            </Button>
          </div>
          <p className="mt-6 text-xs leading-relaxed text-muted-foreground">Testnet only. Do not use real customer data yet.</p>
        </div>
      </main>
    </div>
  )
}
