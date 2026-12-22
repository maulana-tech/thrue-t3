'use client'
import { BadgeCheckIcon, CircleAlertIcon, Loader2Icon, ShieldCheckIcon } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Banner, Wordmark } from '@/components/pieces'
import { claimText, type Proof, type ProofState } from '@/lib/identity'
import { day } from '@/lib/links'
import { cn } from '@/lib/utils'

const STATE: Record<ProofState, { title: string; tone: 'ok' | 'warn' | 'bad' }> = {
  valid: { title: 'Valid proof', tone: 'ok' },
  expired: { title: 'This proof has expired', tone: 'warn' },
  revoked: { title: 'Its owner revoked this proof', tone: 'bad' },
}

export function ProofView({ id }: { id: string }) {
  const [data, setData] = useState<{ proof: Proof; state: ProofState; now: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetch(`/api/id/${id}`)
      .then(async r => {
        const body = await r.json().catch(() => ({}))
        if (!r.ok)
          throw new Error(
            body?.error?.code === 'not_found' ? 'This proof does not exist.' : (body?.error?.message ?? 'The proof could not be checked.'),
          )
        setData(body.result)
      })
      .catch(e => setError(e.message))
  }, [id])
  const valid = data?.state === 'valid'
  return (
    <div className="flex min-h-svh flex-col items-center bg-muted/40 px-4 py-10">
      <Link href="/" className="mb-8">
        <Wordmark />
      </Link>
      <div className="w-full max-w-lg rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        {error ? (
          <p className="text-sm text-muted-foreground">{error}</p>
        ) : !data ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" /> Checking the proof…
          </p>
        ) : (
          <div className="grid gap-6">
            <div className="flex items-start gap-3">
              {valid ? (
                <BadgeCheckIcon className="size-8 shrink-0 text-primary" />
              ) : (
                <CircleAlertIcon className="size-8 shrink-0 text-warn" />
              )}
              <div className="min-w-0">
                <h1 className="text-xl font-medium tracking-tight">{STATE[data.state].title}</h1>
                <p className="mt-1 font-mono text-xs break-all text-muted-foreground">{data.proof.did}</p>
              </div>
            </div>
            {!valid && <Banner tone={STATE[data.state].tone}>Do not rely on the claims below.</Banner>}
            {data.proof.note && <p className="text-sm">For: {data.proof.note}</p>}
            <ul className={cn('grid gap-2', !valid && 'opacity-60')}>
              {data.proof.claims.map(c => (
                <li key={JSON.stringify(c.claim)} className="flex items-start gap-3 rounded-lg border px-3 py-2.5 text-sm">
                  <span className="flex-1">{claimText(c.claim)}</span>
                  <span
                    className={cn(
                      'shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase',
                      c.basis === 'checked' ? 'bg-info text-info-foreground' : 'bg-muted text-muted-foreground',
                    )}
                    title={c.basis === 'checked' ? 'The enclave checked this itself.' : 'Its owner says so; nobody checked it.'}
                  >
                    {c.basis === 'checked' ? 'checked by enclave' : 'declared by owner'}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
              <dt className="text-muted-foreground">Issued</dt>
              <dd>{day(data.proof.issued_at)}</dd>
              <dt className="text-muted-foreground">Valid until</dt>
              <dd>{day(data.proof.expires_at)}</dd>
              {data.proof.screening_version && (
                <>
                  <dt className="text-muted-foreground">Sanctions list</dt>
                  <dd className="font-mono">{data.proof.screening_version}</dd>
                </>
              )}
            </dl>
          </div>
        )}
      </div>
      <p className="mt-6 flex max-w-lg items-center gap-2 text-center text-xs text-muted-foreground">
        <ShieldCheckIcon className="size-4 shrink-0" />
        Checked live in the T3N enclave. Declared claims are what the owner says; checked claims the enclave verified, such as a wallet
        signature.
      </p>
    </div>
  )
}
