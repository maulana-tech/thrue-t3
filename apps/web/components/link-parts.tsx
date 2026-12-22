'use client'
import { CheckIcon, CopyIcon, ExternalLinkIcon } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useLoad } from '@/components/form'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { type LinkPayment, linkPayments, money, REASONS, short } from '@/lib/links'

const EXPLORER = 'https://sepolia.basescan.org'

export const urlOf = (code: string) => (typeof window === 'undefined' ? `/l/${code}` : `${location.origin}/l/${code}`)

export async function connectedAddress(): Promise<string | null> {
  const eth = (window as unknown as { ethereum?: { request: (a: { method: string }) => Promise<unknown> } }).ethereum
  if (!eth) return null
  const [a] = (await eth.request({ method: 'eth_requestAccounts' })) as string[]
  return a ?? null
}

export function Copy({ text, label = 'Copy link' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setDone(true)
        toast.ok('Copied', <span className="font-mono">{text.length > 48 ? `${text.slice(0, 48)}…` : text}</span>)
        setTimeout(() => setDone(false), 1500)
      }}
    >
      {done ? <CheckIcon key="done" className="animate-in zoom-in-50 duration-200" /> : <CopyIcon />}
      {done ? 'Copied' : label}
    </Button>
  )
}

export function Payments({ code }: { code: string }) {
  const { call } = useSession()
  const load = useCallback(() => linkPayments(call, code), [call, code])
  const { data, error } = useLoad(load)
  if (error) return <p className="text-xs text-destructive">{error}</p>
  if (!data) return <p className="text-xs text-muted-foreground">Loading payments…</p>
  if (!data.payments.length) return <p className="text-xs text-muted-foreground">No payments yet.</p>
  return (
    <ul className="divide-y rounded-lg border animate-in fade-in-0 slide-in-from-top-1 duration-200">
      {data.payments.map((p: LinkPayment) => (
        <li key={p.tx} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-xs">
          <Badge tone={p.status === 'paid' ? 'ok' : 'warn'}>{p.status === 'paid' ? 'Paid' : 'Outside terms'}</Badge>
          <span className="font-medium">{money(p.amount_minor, 'USDC')}</span>
          <span className="font-mono text-muted-foreground" title={p.payer}>
            from {short(p.payer)}
          </span>
          {p.reason && <span className="text-muted-foreground">{REASONS[p.reason]}</span>}
          <a
            href={`${EXPLORER}/tx/${p.tx}`}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto inline-flex items-center gap-1 font-mono underline"
          >
            {short(p.tx)} <ExternalLinkIcon className="size-3" />
          </a>
          <span className="w-full text-muted-foreground sm:w-auto">{new Date(p.at * 1000).toLocaleString()}</span>
        </li>
      ))}
    </ul>
  )
}
