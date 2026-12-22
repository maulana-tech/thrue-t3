'use client'
import { CheckCircle2Icon, ExternalLinkIcon, Loader2Icon, ShieldCheckIcon, WalletIcon } from 'lucide-react'
import Link from 'next/link'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { TextInput } from '@/components/form'
import { Banner, Wordmark } from '@/components/pieces'
import { Button } from '@/components/ui/button'
import {
  amountText,
  BASE_SEPOLIA,
  type LinkPayment,
  money,
  type PayResult,
  type PublicLink,
  parseAmount,
  REASONS,
  short,
  toUnits,
  transferData,
} from '@/lib/links'

type Ethereum = { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> }
const wallet = () => (typeof window === 'undefined' ? undefined : (window as unknown as { ethereum?: Ethereum }).ethereum)

const CODES: Record<string, string> = {
  tx_not_found: 'The chain does not show this transaction yet.',
  tx_failed: 'The transaction failed on the chain, so nothing was paid.',
  no_transfer_to_recipient: 'This transaction did not send the token to this link’s recipient.',
  several_payers: 'This transaction moved money from several accounts. Pay in a transaction of your own.',
  tx_already_used: 'This transaction was already recorded.',
  chain_unreachable: 'The chain could not be reached. Try again in a minute.',
  chain_error: 'The chain gave an answer that could not be read. Try again in a minute.',
  egress_not_granted: 'This server may not read the chain yet. Tell the person who sent you the link.',
  not_found: 'This link does not exist.',
  too_many_requests: 'Too many tries. Wait a minute.',
}
const say = (code: string, fallback?: string) => CODES[code] ?? fallback ?? code.replaceAll('_', ' ')

async function api<T>(code: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/links/${code}`, init)
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(say(body?.error?.code ?? 'error', body?.error?.message)), { code: body?.error?.code })
  return body.result as T
}

const report = (code: string, tx: string) =>
  api<PayResult>(code, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tx }) })

type Step =
  { at: 'idle' } | { at: 'wallet'; text: string } | { at: 'chain'; tx: string } | { at: 'done'; payment: LinkPayment; explorer: string }

export function Pay({ code }: { code: string }) {
  const [link, setLink] = useState<PublicLink | null>(null)
  const [missing, setMissing] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [step, setStep] = useState<Step>({ at: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const [pasted, setPasted] = useState('')
  const [hasWallet, setHasWallet] = useState(false)

  useEffect(() => {
    setHasWallet(!!wallet())
    api<{ link: PublicLink }>(code)
      .then(r => {
        setLink(r.link)
        if (r.link.amount_minor) setAmount((r.link.amount_minor / 100).toFixed(2))
      })
      .catch(e => setMissing(e.message))
  }, [code])

  /** The chain may need a few seconds to show a new transaction, so not-found is asked again for a while. */
  const confirm = useCallback(
    async (tx: string) => {
      setStep({ at: 'chain', tx })
      setError(null)
      const until = Date.now() + 120_000
      for (;;) {
        try {
          const r = await report(code, tx)
          if (r.status === 'ok') return setStep({ at: 'done', payment: r.payment, explorer: r.explorer })
          if (r.code !== 'tx_not_found' || Date.now() > until) throw new Error(say(r.code))
        } catch (e) {
          setStep({ at: 'idle' })
          return setError(e instanceof Error ? e.message : String(e))
        }
        await new Promise(r => setTimeout(r, 4000))
      }
    },
    [code],
  )

  const minor = link?.amount_minor ?? parseAmount(amount)
  const inRange = !!link && !!minor && (!link.min_minor || minor >= link.min_minor) && (!link.max_minor || minor <= link.max_minor)

  const payWithWallet = async () => {
    const eth = wallet()
    if (!eth || !link || !minor) return
    setError(null)
    try {
      setStep({ at: 'wallet', text: 'Connect your wallet…' })
      const [from] = (await eth.request({ method: 'eth_requestAccounts' })) as string[]
      setStep({ at: 'wallet', text: 'Switch to Base Sepolia…' })
      try {
        await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: BASE_SEPOLIA.chainId }] })
      } catch (e) {
        if ((e as { code?: number }).code !== 4902) throw e
        await eth.request({ method: 'wallet_addEthereumChain', params: [BASE_SEPOLIA] })
      }
      setStep({ at: 'wallet', text: 'Confirm the payment in your wallet…' })
      const tx = (await eth.request({
        method: 'eth_sendTransaction',
        params: [{ from, to: link.token, data: transferData(link.recipient, toUnits(minor, link.decimals)) }],
      })) as string
      await confirm(tx)
    } catch (e) {
      setStep({ at: 'idle' })
      const m = (e as { message?: string; code?: number }).code === 4001 ? 'You cancelled in your wallet.' : (e as Error).message
      setError(m || 'The wallet did not send the payment.')
    }
  }

  const submitPasted = (e: FormEvent) => {
    e.preventDefault()
    const tx = pasted.trim()
    if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) return setError('A transaction hash is 0x followed by 64 characters.')
    void confirm(tx)
  }

  return (
    <div className="flex min-h-svh flex-col items-center bg-muted/40 px-4 py-10">
      <Link href="/" className="mb-8">
        <Wordmark />
      </Link>
      <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        {missing ? (
          <p className="text-sm text-muted-foreground">{missing}</p>
        ) : !link ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" /> Loading the link…
          </p>
        ) : step.at === 'done' ? (
          <Done link={link} payment={step.payment} explorer={step.explorer} />
        ) : (
          <div className="grid gap-6">
            <div>
              <p className="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">Payment request</p>
              <h1 className="mt-2 text-xl font-medium tracking-tight">{link.title}</h1>
              {link.memo && <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">{link.memo}</p>}
            </div>
            <div className="rounded-xl bg-muted/60 p-4">
              {link.amount_minor ? (
                <p className="text-3xl font-medium tracking-tight">{money(link.amount_minor, link.currency)}</p>
              ) : (
                <div className="grid gap-1.5">
                  <label htmlFor="pay-amount" className="text-xs text-muted-foreground">
                    {amountText(link)}
                  </label>
                  <span className="flex items-center gap-2">
                    <TextInput
                      id="pay-amount"
                      inputMode="decimal"
                      value={amount}
                      onChange={e => setAmount(e.target.value)}
                      placeholder="0.00"
                      className="h-11 text-lg"
                      aria-label="Amount"
                    />
                    <span className="text-sm font-medium">{link.currency}</span>
                  </span>
                </div>
              )}
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
                <dt className="text-muted-foreground">To</dt>
                <dd className="font-mono" title={link.recipient}>
                  {short(link.recipient)}
                </dd>
                <dt className="text-muted-foreground">Network</dt>
                <dd>Base Sepolia (testnet), {link.currency}</dd>
                {link.expires_at && (
                  <>
                    <dt className="text-muted-foreground">Until</dt>
                    <dd>{new Date(link.expires_at * 1000).toLocaleString()}</dd>
                  </>
                )}
              </dl>
            </div>

            {link.state !== 'open' ? (
              <Banner tone="warn">This link is {link.state}. Do not pay with it.</Banner>
            ) : step.at === 'chain' ? (
              <p className="flex items-center gap-2 text-sm">
                <Loader2Icon className="size-4 animate-spin" />
                Waiting for the chain to show the transfer…
              </p>
            ) : (
              <>
                <Button size="lg" onClick={payWithWallet} disabled={!hasWallet || !inRange || step.at === 'wallet'} className="h-11">
                  {step.at === 'wallet' ? <Loader2Icon className="animate-spin" /> : <WalletIcon />}
                  {step.at === 'wallet'
                    ? step.text
                    : hasWallet
                      ? `Pay ${minor && inRange ? money(minor, link.currency) : ''}`
                      : 'No wallet in this browser'}
                </Button>
                {!inRange && amount && <p className="-mt-3 text-xs text-destructive">Enter an amount within {amountText(link)}.</p>}
                <details className="group text-sm">
                  <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                    Paid from another wallet? Paste the transaction
                  </summary>
                  <form onSubmit={submitPasted} className="mt-3 flex gap-2">
                    <TextInput
                      value={pasted}
                      onChange={e => setPasted(e.target.value)}
                      placeholder="0x…"
                      className="font-mono text-xs"
                      aria-label="Transaction hash"
                    />
                    <Button type="submit" variant="outline">
                      Check
                    </Button>
                  </form>
                </details>
              </>
            )}
            {error && (
              <Banner tone="bad" role="alert">
                {error}
              </Banner>
            )}
          </div>
        )}
      </div>
      <p className="mt-6 flex max-w-md items-center gap-2 text-center text-xs text-muted-foreground">
        <ShieldCheckIcon className="size-4 shrink-0" />
        The payment is marked paid only when the T3N enclave reads it from the chain. Testnet only: use test tokens.
      </p>
    </div>
  )
}

function Done({ link, payment, explorer }: { link: PublicLink; payment: LinkPayment; explorer: string }) {
  const ok = payment.status === 'paid'
  return (
    <div className="grid gap-5 text-center">
      <CheckCircle2Icon className={ok ? 'mx-auto size-10 text-primary' : 'mx-auto size-10 text-warn'} />
      <div>
        <h1 className="text-xl font-medium tracking-tight">{ok ? 'Paid' : 'Received, outside the terms'}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {money(payment.amount_minor, link.currency)} for {link.title}
          {payment.reason ? `. ${REASONS[payment.reason]}; the recipient will see it.` : '.'}
        </p>
      </div>
      <a
        href={explorer}
        target="_blank"
        rel="noopener noreferrer"
        className="mx-auto inline-flex items-center gap-1.5 font-mono text-xs underline"
      >
        {short(payment.tx)} <ExternalLinkIcon className="size-3.5" />
      </a>
    </div>
  )
}
