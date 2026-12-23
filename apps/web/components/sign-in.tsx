'use client'
import { EyeIcon, LoaderIcon, LogInIcon, WalletIcon } from 'lucide-react'
import Link from 'next/link'
import { Banner, MonoLabel, PixelBand, Wordmark } from '@/components/pieces'
import { ThemeToggle } from '@/components/theme'
import { Button } from '@/components/ui/button'

export function SignIn({
  step,
  error,
  label,
  sponsored,
  onSignIn,
  onPreview,
}: {
  step: string | null
  error: string | null
  label: string
  /** This server signs people in and pays for their calls; they need no T3N account. */
  sponsored: boolean
  onSignIn: () => void
  onPreview: () => void
}) {
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <aside className="theme-light relative hidden flex-col bg-cobalt text-white lg:flex">
        <div className="p-6">
          <Link href="/" aria-label="Thrue-Term home">
            <Wordmark />
          </Link>
        </div>
        <div className="mt-auto px-6 pb-10">
          <MonoLabel className="text-white/80">Three guards, one enclave</MonoLabel>
          <p className="mt-5 max-w-lg text-6xl leading-[0.98] font-normal tracking-[-0.02em]">
            {sponsored ? 'Sign in and start.' : 'Your wallet is your account.'}
          </p>
          <p className="mt-6 max-w-sm text-white/75">
            {sponsored
              ? 'Your policies, payments and history stay in the T3N enclave, and personal data is hidden before a model sees it.'
              : 'There is no password, and our server holds no key that can open your data.'}
          </p>
        </div>
        <PixelBand seed={3} rows={4} cols={20} />
      </aside>

      <main className="relative flex flex-col justify-center px-4 py-12 sm:px-10">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <div className="mb-10 lg:hidden">
          <Link href="/" aria-label="Thrue-Term home">
            <Wordmark />
          </Link>
        </div>
        <div className="w-full max-w-md sm:mx-auto">
          <h1 className="text-4xl font-normal tracking-[-0.02em]">Sign in</h1>
          <p className="mt-2 mb-8 text-sm text-muted-foreground">
            {sponsored
              ? 'With e-mail, Google, a passkey or your wallet. You need no T3N account and no credits.'
              : 'You sign one message. This tab then encrypts everything for the enclave before it leaves your browser.'}
          </p>
          <div className="grid gap-3">
            <Button size="lg" onClick={onSignIn} disabled={step !== null}>
              {step ? <LoaderIcon className="animate-spin" /> : sponsored ? <LogInIcon /> : <WalletIcon />}
              {step ?? label}
            </Button>
            <Button size="lg" variant="outline" onClick={onPreview} disabled={step !== null}>
              <EyeIcon />
              Look around with sample data
            </Button>
          </div>
          {error && (
            <Banner tone="bad" role="alert" className="mt-5">
              {error}
            </Banner>
          )}
          {!sponsored && (
            <p className="mt-6 text-sm">
              First time here?{' '}
              <Link href="/docs/quickstart" className="text-primary underline underline-offset-4">
                Get test credits and set up your wallet
              </Link>
            </p>
          )}
          <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
            {sponsored
              ? 'Testnet only. Thrue-Term pays for your calls. Do not use real customer data yet.'
              : 'Testnet only. Calls are paid with your own T3N test credits. Do not use real customer data yet.'}
          </p>
        </div>
      </main>
    </div>
  )
}
