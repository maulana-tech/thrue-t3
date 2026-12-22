'use client'
import { ExternalLinkIcon, PlusIcon, ReceiptIcon, Trash2Icon, XIcon } from 'lucide-react'
import { type FormEvent, useCallback, useState } from 'react'
import { Field, Submit, TextArea, TextInput, useAction, useLoad } from '@/components/form'
import { Copy, connectedAddress, Payments, urlOf } from '@/components/link-parts'
import { Banner, Card, Empty, PageHeader, Stat } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/ui/confirm'
import { toast } from '@/components/ui/toast'
import { closeLink, createLink, day, type Link, listLinks, money, parseAmount, short, stateOf, totalOf } from '@/lib/links'

type Row = { id: number; description: string; quantity: string; price: string }
let ids = 0
const blank = (): Row => ({ id: ++ids, description: '', quantity: '1', price: '' })
const LABEL = { open: 'Unpaid', paid: 'Paid', overdue: 'Overdue', closed: 'Void', expired: 'Expired' } as const
const TONE = { open: 'info', paid: 'ok', overdue: 'warn', closed: 'neutral', expired: 'neutral' } as const

function nextNumber(existing: readonly Link[]) {
  const d = new Date()
  const prefix = `INV-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}-`
  const n = existing.filter(l => l.invoice?.number.startsWith(prefix)).length + 1
  return `${prefix}${String(n).padStart(3, '0')}`
}

function NewInvoice({ existing, onDone }: { existing: readonly Link[]; onDone: (l: Link) => void }) {
  const { call, preview } = useSession()
  const [number, setNumber] = useState('')
  const [issuer, setIssuer] = useState('')
  const [billTo, setBillTo] = useState('')
  const [rows, setRows] = useState<Row[]>([blank()])
  const [due, setDue] = useState('14')
  const [notes, setNotes] = useState('')
  const [recipient, setRecipient] = useState('')
  const parsed = rows.map(r => ({
    description: r.description.trim(),
    quantity: Number(r.quantity),
    unit_minor: parseAmount(r.price),
  }))
  const filled = parsed.filter(r => r.description || r.unit_minor)
  const total = filled.every(r => r.unit_minor && Number.isInteger(r.quantity) && r.quantity > 0)
    ? totalOf(filled as { description: string; quantity: number; unit_minor: number }[])
    : null
  const set = (i: number, patch: Partial<Row>) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  const create = useAction(async () => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(recipient.trim())) throw new Error('Paid to must be a 0x wallet address.')
    if (!filled.length) throw new Error('Add at least one item.')
    const bad = filled.findIndex(r => !r.description || !r.unit_minor || !Number.isInteger(r.quantity) || r.quantity < 1)
    if (bad >= 0) throw new Error(`Item ${bad + 1} needs a description, a quantity of 1 or more and a price such as 120.00.`)
    const num = number.trim() || nextNumber(existing)
    const { link } = await createLink(call, {
      title: `Invoice ${num}`,
      recipient: recipient.trim(),
      invoice: {
        number: num,
        issuer: issuer.trim(),
        bill_to: billTo.trim(),
        items: filled as { description: string; quantity: number; unit_minor: number }[],
        ...(due ? { due_at: Math.floor(Date.now() / 1000) + Number(due) * 86_400 } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      },
    })
    setNumber('')
    setBillTo('')
    setRows([blank()])
    setNotes('')
    onDone(link)
    toast.ok(`${num} created`, `${money(link.amount_minor ?? 0, 'USDC')} to ${billTo.trim().split('\n')[0]}`)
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
    <Card title="New invoice" description="Paid in USDC on Base Sepolia (testnet), once. The customer needs no account.">
      <form onSubmit={submit} className="grid gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="From" htmlFor="inv-issuer" hint="Your name or company, as it should read.">
            <TextInput id="inv-issuer" required maxLength={200} value={issuer} onChange={e => setIssuer(e.target.value)} />
          </Field>
          <Field label="Number" htmlFor="inv-number">
            <TextInput
              id="inv-number"
              maxLength={40}
              value={number}
              onChange={e => setNumber(e.target.value)}
              placeholder={nextNumber(existing)}
              className="font-mono text-xs"
            />
          </Field>
        </div>
        <Field label="Bill to" htmlFor="inv-bill">
          <TextArea
            id="inv-bill"
            required
            rows={2}
            maxLength={300}
            value={billTo}
            onChange={e => setBillTo(e.target.value)}
            placeholder="Customer name and address"
          />
        </Field>
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Items</legend>
          <div className="hidden grid-cols-[1fr_4rem_6.5rem_2rem] gap-2 text-xs text-muted-foreground sm:grid">
            <span>Description</span>
            <span>Qty</span>
            <span>Price, USDC</span>
          </div>
          {rows.map((r, i) => (
            <div key={r.id} className="grid grid-cols-[1fr_4rem_6.5rem_2rem] gap-2 animate-in fade-in-0 slide-in-from-top-1 duration-200">
              <TextInput
                aria-label={`Item ${i + 1} description`}
                maxLength={200}
                value={r.description}
                onChange={e => set(i, { description: e.target.value })}
                placeholder="Design work"
              />
              <TextInput
                aria-label={`Item ${i + 1} quantity`}
                inputMode="numeric"
                value={r.quantity}
                onChange={e => set(i, { quantity: e.target.value.replace(/\D/g, '').slice(0, 5) })}
              />
              <TextInput
                aria-label={`Item ${i + 1} price`}
                inputMode="decimal"
                value={r.price}
                onChange={e => set(i, { price: e.target.value })}
                placeholder="0.00"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="self-center"
                aria-label={`Remove item ${i + 1}`}
                disabled={rows.length === 1}
                onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}
              >
                <Trash2Icon />
              </Button>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3">
            <Button type="button" variant="ghost" size="sm" onClick={() => setRows(rs => [...rs, blank()])} disabled={rows.length >= 50}>
              <PlusIcon /> Add item
            </Button>
            <p className="text-sm">
              Total{' '}
              <span key={total ?? 0} className="inline-block font-medium tabular-nums animate-in fade-in-0 zoom-in-95 duration-200">
                {total ? money(total, 'USDC') : '–'}
              </span>
            </p>
          </div>
        </fieldset>
        <Field label="Paid to" htmlFor="inv-recipient" hint="Your wallet. Every transfer is checked against it.">
          <div className="flex gap-2">
            <TextInput
              id="inv-recipient"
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
        <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
          <Field label="Due in" htmlFor="inv-due" hint="Days. Empty: no due date.">
            <TextInput
              id="inv-due"
              inputMode="numeric"
              value={due}
              onChange={e => setDue(e.target.value.replace(/\D/g, '').slice(0, 3))}
              placeholder="None"
            />
          </Field>
          <Field label="Notes" htmlFor="inv-notes">
            <TextInput
              id="inv-notes"
              maxLength={1000}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Optional, such as payment terms"
            />
          </Field>
        </div>
        {create.error && (
          <Banner tone="bad" role="alert">
            {create.error}
          </Banner>
        )}
        <Submit pending={create.pending} done={create.done} disabled={preview} icon={<ReceiptIcon />} className="justify-self-start">
          Create invoice
        </Submit>
      </form>
    </Card>
  )
}

function InvoiceRow({ link, now, onChanged }: { link: Link; now: number; onChanged: () => void }) {
  const { call, preview } = useSession()
  const [open, setOpen] = useState(false)
  const inv = link.invoice
  const voidIt = useAction(async () => {
    await closeLink(call, link.code)
    toast.info(`${link.invoice?.number} voided`)
    onChanged()
  })
  if (!inv) return null
  const state = stateOf(link, now)
  return (
    <li className="grid gap-3 p-4 transition-colors animate-in fade-in-0 duration-300 hover:bg-muted/30">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm">{inv.number}</span>
            <Badge tone={TONE[state]}>{LABEL[state]}</Badge>
          </p>
          <p className="mt-1 truncate text-sm">{inv.bill_to.split('\n')[0]}</p>
          <p className="text-xs text-muted-foreground">
            {inv.items.length} item{inv.items.length === 1 ? '' : 's'} · issued {day(link.created_at)}
            {inv.due_at && ` · due ${day(inv.due_at)}`} · to <span className="font-mono">{short(link.recipient)}</span>
          </p>
        </div>
        <p className="text-right text-sm font-medium">{money(link.amount_minor ?? 0, link.currency)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Copy text={urlOf(link.code)} label="Copy pay link" />
        <Button variant="ghost" size="sm" asChild>
          <a href={`/l/${link.code}`} target="_blank" rel="noopener">
            <ExternalLinkIcon /> Open
          </a>
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setOpen(o => !o)} aria-expanded={open}>
          Payments
        </Button>
        {(state === 'open' || state === 'overdue') && (
          <Confirm
            title={`Void ${inv.number}?`}
            body="The customer can no longer pay it. A transfer made later is still recorded, so you can refund it."
            action="Void invoice"
            onConfirm={() => void voidIt.start()}
          >
            <Button variant="ghost" size="sm" className="ml-auto text-destructive" disabled={voidIt.pending || preview}>
              <XIcon /> Void
            </Button>
          </Confirm>
        )}
      </div>
      {voidIt.error && <p className="text-xs text-destructive">{voidIt.error}</p>}
      {open && <Payments code={link.code} />}
    </li>
  )
}

export default function InvoicesPage() {
  const { call } = useSession()
  const load = useCallback(() => listLinks(call), [call])
  const { data, error, reload } = useLoad(load)
  const [made, setMade] = useState<Link | null>(null)
  const invoices = (data?.links ?? []).filter(l => l.invoice)
  const now = data?.now ?? Math.floor(Date.now() / 1000)
  const states = invoices.map(l => stateOf(l, now))
  const owed = invoices.filter((_, i) => states[i] === 'open' || states[i] === 'overdue').reduce((n, l) => n + (l.amount_minor ?? 0), 0)
  return (
    <>
      <PageHeader label="ops-guard" title="Invoices">
        Send an invoice with a pay link. It is marked paid only when the enclave reads the transfer from the chain, and only once.
      </PageHeader>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Outstanding" value={money(owed, 'USDC')} icon={<ReceiptIcon />} />
        <Stat label="Overdue" value={states.filter(s => s === 'overdue').length} />
        <Stat
          label="Paid"
          value={money(
            invoices.reduce((n, l) => n + l.paid_minor, 0),
            'USDC',
          )}
        />
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,30rem)_1fr]">
        <NewInvoice
          existing={invoices}
          onDone={l => {
            setMade(l)
            void reload()
          }}
        />
        <div className="grid gap-4">
          {made && (
            <Banner tone="ok" role="status" className="flex flex-wrap items-center gap-3">
              <span className="min-w-0 flex-1">
                {made.invoice?.number} is ready: <span className="font-mono">{urlOf(made.code)}</span>
              </span>
              <Copy text={urlOf(made.code)} label="Copy pay link" />
            </Banner>
          )}
          <Card title="Your invoices" flush>
            {error ? (
              <p className="p-4 text-sm text-destructive">{error}</p>
            ) : !data ? (
              <p className="p-4 text-sm text-muted-foreground">Loading…</p>
            ) : invoices.length === 0 ? (
              <div className="p-4">
                <Empty title="No invoices yet">Create one, then send its pay link to the customer.</Empty>
              </div>
            ) : (
              <ul className="divide-y">
                {invoices.map(l => (
                  <InvoiceRow key={l.code} link={l} now={now} onChanged={() => void reload()} />
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
