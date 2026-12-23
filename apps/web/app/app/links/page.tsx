'use client'
import { ExternalLinkIcon, LinkIcon, PlusIcon, XIcon } from 'lucide-react'
import { type FormEvent, useCallback, useState } from 'react'
import { Field, Options, Submit, TextArea, TextInput, useAction, useLoad } from '@/components/form'
import { Copy, connectedAddress, Payments, urlOf } from '@/components/link-parts'
import { Banner, Card, Empty, PageHeader, Stat } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/ui/confirm'
import { toast } from '@/components/ui/toast'
import {
  amountText,
  closeLink,
  createLink,
  type Link,
  listLinks,
  money,
  type NewLink,
  parseAmount,
  short,
  stateOf,
  withMade,
} from '@/lib/links'
import { cn } from '@/lib/utils'

type Kind = 'fixed' | 'range'
const KINDS: { value: Kind; title: string; body: string }[] = [
  { value: 'fixed', title: 'Fixed amount', body: 'A product or a service' },
  { value: 'range', title: 'Payer chooses', body: 'A tip, donation or deposit, within limits' },
]

function NewLinkForm({ onDone }: { onDone: (l: Link) => void }) {
  const { call, preview } = useSession()
  const [title, setTitle] = useState('')
  const [memo, setMemo] = useState('')
  const [recipient, setRecipient] = useState('')
  const [kind, setKind] = useState<Kind>('fixed')
  const [amount, setAmount] = useState('')
  const [min, setMin] = useState('')
  const [max, setMax] = useState('')
  const [days, setDays] = useState('')
  const create = useAction(async () => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(recipient.trim())) throw new Error('The recipient must be a 0x wallet address.')
    const input: NewLink = { title: title.trim(), recipient: recipient.trim(), ...(memo.trim() ? { memo: memo.trim() } : {}) }
    if (kind === 'fixed') {
      const a = parseAmount(amount)
      if (!a) throw new Error('Enter the amount, such as 25.00.')
      input.amount_minor = a
    } else {
      const lo = min ? parseAmount(min) : undefined
      const hi = max ? parseAmount(max) : undefined
      if (lo === null || hi === null) throw new Error('Enter limits such as 5.00 and 500.00, or leave them empty.')
      if (lo && hi && lo > hi) throw new Error('The lower limit is above the upper one.')
      Object.assign(input, lo ? { min_minor: lo } : {}, hi ? { max_minor: hi } : {})
    }
    if (days) input.expires_at = Math.floor(Date.now() / 1000) + Number(days) * 86_400
    const { link } = await createLink(call, input)
    setTitle('')
    setMemo('')
    setAmount('')
    onDone(link)
    toast.ok('Link created', link.title)
    return link
  })
  const useMine = useAction(async () => {
    const a = await connectedAddress()
    if (!a) throw new Error('No wallet in this browser. Paste the address instead.')
    setRecipient(a)
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void create.start()
  }
  return (
    <Card title="New link" description="USDC on Base Sepolia (testnet). The payer needs no account.">
      <form onSubmit={submit} className="grid gap-5">
        <Field label="What it is for" htmlFor="link-title">
          <TextInput
            id="link-title"
            required
            maxLength={120}
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Website design, workshop ticket"
          />
        </Field>
        <Options label="Amount" value={kind} options={KINDS} onChange={setKind} disabled={preview} />
        {kind === 'fixed' ? (
          <Field label="Amount in USDC" htmlFor="link-amount">
            <TextInput
              id="link-amount"
              inputMode="decimal"
              required
              value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder="25.00"
            />
          </Field>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="At least" htmlFor="link-min">
              <TextInput id="link-min" inputMode="decimal" value={min} onChange={e => setMin(e.target.value)} placeholder="Optional" />
            </Field>
            <Field label="At most" htmlFor="link-max">
              <TextInput id="link-max" inputMode="decimal" value={max} onChange={e => setMax(e.target.value)} placeholder="Optional" />
            </Field>
          </div>
        )}
        <Field label="Paid to" htmlFor="link-recipient" hint="Your wallet. The payer sees it; it is checked against every transfer.">
          <div className="flex gap-2">
            <TextInput
              id="link-recipient"
              required
              value={recipient}
              onChange={e => setRecipient(e.target.value)}
              placeholder="0x…"
              className="font-mono text-xs"
            />
            <Button type="button" variant="outline" onClick={() => void useMine.start()} disabled={useMine.pending || preview}>
              Use my wallet
            </Button>
          </div>
        </Field>
        {useMine.error && <p className="-mt-3 text-xs text-destructive">{useMine.error}</p>}
        <Field label="Note for the payer" htmlFor="link-memo">
          <TextArea id="link-memo" rows={2} maxLength={500} value={memo} onChange={e => setMemo(e.target.value)} placeholder="Optional" />
        </Field>
        <Field label="Expires after" htmlFor="link-days" hint="Days. Leave empty to keep it open until you close it.">
          <TextInput
            id="link-days"
            inputMode="numeric"
            value={days}
            onChange={e => setDays(e.target.value.replace(/\D/g, '').slice(0, 3))}
            placeholder="Never"
            className="max-w-32"
          />
        </Field>
        {create.error && (
          <Banner tone="bad" role="alert">
            {create.error}
          </Banner>
        )}
        <Submit pending={create.pending} done={create.done} disabled={preview} icon={<PlusIcon />} className="justify-self-start">
          Create link
        </Submit>
      </form>
    </Card>
  )
}

function LinkRow({ link, now, onClosed }: { link: Link; now: number; onClosed: () => void }) {
  const { call, preview } = useSession()
  const [open, setOpen] = useState(false)
  const close = useAction(async () => {
    await closeLink(call, link.code)
    toast.info('Link closed', link.title)
    onClosed()
  })
  const state = stateOf(link, now)
  return (
    <li className="grid gap-3 p-4 transition-colors animate-in fade-in-0 duration-300 hover:bg-muted/30">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="truncate font-medium">{link.title}</span>
            <Badge tone={state === 'open' ? 'ok' : 'neutral'}>{state}</Badge>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {amountText(link)} · to <span className="font-mono">{short(link.recipient)}</span>
            {link.expires_at && ` · until ${new Date(link.expires_at * 1000).toLocaleDateString()}`}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-medium">{money(link.paid_minor, link.currency)}</p>
          <p className="text-xs text-muted-foreground">
            {link.paid_count} payment{link.paid_count === 1 ? '' : 's'}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 truncate rounded bg-muted px-2 py-1 font-mono text-xs">{urlOf(link.code)}</code>
        <Copy text={urlOf(link.code)} />
        <Button variant="ghost" size="sm" asChild>
          <a href={`/l/${link.code}`} target="_blank" rel="noopener">
            <ExternalLinkIcon /> Open
          </a>
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setOpen(o => !o)} aria-expanded={open}>
          Payments
        </Button>
        {state === 'open' && (
          <Confirm
            title="Close this link?"
            body="Nobody can pay with it any more. A transfer made later is still recorded, as outside the terms."
            action="Close link"
            onConfirm={() => void close.start()}
          >
            <Button variant="ghost" size="sm" className="ml-auto text-destructive" disabled={close.pending || preview}>
              <XIcon /> Close
            </Button>
          </Confirm>
        )}
      </div>
      {close.error && <p className="text-xs text-destructive">{close.error}</p>}
      {open && <Payments code={link.code} />}
    </li>
  )
}

export default function LinksPage() {
  const { call } = useSession()
  const load = useCallback(() => listLinks(call), [call])
  const { data, error, reload } = useLoad(load)
  const [made, setMade] = useState<Link | null>(null)
  // invoices have their own page
  const links = withMade(data?.links ?? [], made).filter(l => !l.invoice)
  const now = data?.now ?? Math.floor(Date.now() / 1000)
  const received = links.reduce((n, l) => n + l.paid_minor, 0)
  return (
    <>
      <PageHeader label="Get paid" title="Payment links">
        Share a link, get paid in USDC. The enclave reads each transfer from the chain and screens the payer before it is recorded, so
        nothing counts as paid on anyone’s word.
      </PageHeader>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Open links" value={links.filter(l => stateOf(l, now) === 'open').length} icon={<LinkIcon />} />
        <Stat label="Received" value={money(received, 'USDC')} />
        <Stat label="Payments" value={links.reduce((n, l) => n + l.paid_count, 0)} />
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,26rem)_1fr]">
        <NewLinkForm
          onDone={l => {
            setMade(l)
            void reload()
          }}
        />
        <div className="grid gap-4">
          {made && (
            <Banner tone="ok" role="status" className="flex flex-wrap items-center gap-3">
              <span className="min-w-0 flex-1">
                Link ready: <span className="font-mono">{urlOf(made.code)}</span>
              </span>
              <Copy text={urlOf(made.code)} />
            </Banner>
          )}
          <Card title="Your links" flush>
            {error ? (
              <p className="p-4 text-sm text-destructive">{error}</p>
            ) : !data ? (
              <p className="p-4 text-sm text-muted-foreground">Loading…</p>
            ) : links.length === 0 ? (
              <div className="p-4">
                <Empty title="No links yet">Create one on the left, then send it to the person who pays.</Empty>
              </div>
            ) : (
              <ul className={cn('divide-y')}>
                {links.map(l => (
                  <LinkRow key={l.code} link={l} now={now} onClosed={() => void reload()} />
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
