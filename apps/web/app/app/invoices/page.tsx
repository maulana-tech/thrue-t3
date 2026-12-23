'use client'
import { ExternalLinkIcon, PlusIcon, ReceiptIcon, Trash2Icon, XIcon } from 'lucide-react'
import { type FormEvent, useCallback, useState } from 'react'
import { Field, Submit, TextArea, TextInput, useAction, useLoad } from '@/components/form'
import { Copy, connectedAddress, Payments, urlOf } from '@/components/link-parts'
import { Banner, Card, PageHeader, Stat } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/ui/confirm'
import { Dialog } from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'
import { closeLink, createLink, day, type Link, listLinks, money, parseAmount, short, stateOf, totalOf, withMade } from '@/lib/links'
import { cn } from '@/lib/utils'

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

function NewInvoice({ existing, onDone, onCancel }: { existing: readonly Link[]; onDone: (l: Link) => void; onCancel: () => void }) {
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
    <form onSubmit={submit} className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-[1fr_11rem]">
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
      <Field label="Bill to" htmlFor="inv-bill" hint="The customer needs no account. They pay from any wallet.">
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
      <fieldset className="grid gap-2 rounded-xl border bg-muted/30 p-4">
        <legend className="sr-only">Items</legend>
        <div className="hidden grid-cols-[1fr_4rem_6.5rem_2rem] gap-2 text-xs text-muted-foreground sm:grid">
          <span>Item</span>
          <span>Qty</span>
          <span className="text-right">Price, USDC</span>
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
              className="text-right tabular-nums"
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
        <div className="flex items-end justify-between gap-3 border-t pt-3">
          <Button type="button" variant="ghost" size="sm" onClick={() => setRows(rs => [...rs, blank()])} disabled={rows.length >= 50}>
            <PlusIcon /> Add item
          </Button>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Total</p>
            <p key={total ?? 0} className="text-2xl font-medium tabular-nums animate-in fade-in-0 zoom-in-95 duration-200">
              {total ? money(total, 'USDC') : '0.00 USDC'}
            </p>
          </div>
        </div>
      </fieldset>
      <Field
        label="Paid to"
        htmlFor="inv-recipient"
        hint="Your wallet on Base Sepolia (testnet). Every transfer is checked against it, once."
      >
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
      <div className="flex justify-end gap-2 border-t pt-4">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Submit pending={create.pending} done={create.done} disabled={preview} icon={<ReceiptIcon />}>
          Create invoice
        </Submit>
      </div>
    </form>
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

type Filter = 'all' | 'unpaid' | 'overdue' | 'paid' | 'void'
const FILTERS: { value: Filter; label: string; match: (s: ReturnType<typeof stateOf>) => boolean }[] = [
  { value: 'all', label: 'All', match: () => true },
  { value: 'unpaid', label: 'Unpaid', match: s => s === 'open' },
  { value: 'overdue', label: 'Overdue', match: s => s === 'overdue' },
  { value: 'paid', label: 'Paid', match: s => s === 'paid' },
  { value: 'void', label: 'Void', match: s => s === 'closed' || s === 'expired' },
]

export default function InvoicesPage() {
  const { call, preview } = useSession()
  const load = useCallback(() => listLinks(call), [call])
  const { data, error, reload } = useLoad(load)
  const [made, setMade] = useState<Link | null>(null)
  const [creating, setCreating] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const invoices = withMade(data?.links ?? [], made).filter(l => l.invoice)
  const now = data?.now ?? Math.floor(Date.now() / 1000)
  const states = invoices.map(l => stateOf(l, now))
  const sum = (pick: (s: ReturnType<typeof stateOf>) => boolean) =>
    invoices.filter((_, i) => pick(states[i]!)).reduce((n, l) => n + (l.amount_minor ?? 0), 0)
  const overdue = states.filter(s => s === 'overdue').length
  const shown = invoices.filter((_, i) => FILTERS.find(f => f.value === filter)!.match(states[i]!))
  return (
    <>
      <PageHeader
        label="Get paid"
        title="Invoices"
        actions={
          <Button onClick={() => setCreating(true)} disabled={preview}>
            <PlusIcon /> New invoice
          </Button>
        }
      >
        Send an invoice with a pay link. It is marked paid only when the enclave reads the transfer from the chain, and only once.
      </PageHeader>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat
          label="Outstanding"
          value={money(
            sum(s => s === 'open' || s === 'overdue'),
            'USDC',
          )}
          hint={`${states.filter(s => s === 'open' || s === 'overdue').length} unpaid`}
          icon={<ReceiptIcon />}
        />
        <Stat
          label="Overdue"
          value={money(
            sum(s => s === 'overdue'),
            'USDC',
          )}
          hint={overdue ? `${overdue} past the due date` : 'Nothing late'}
        />
        <Stat
          label="Paid"
          value={money(
            invoices.reduce((n, l) => n + l.paid_minor, 0),
            'USDC',
          )}
          hint={`${states.filter(s => s === 'paid').length} invoices`}
        />
      </div>
      {made && (
        <Banner tone="ok" role="status" className="flex flex-wrap items-center gap-3">
          <span className="min-w-0 flex-1">
            {made.invoice?.number} is ready. Send this link to the customer: <span className="font-mono">{urlOf(made.code)}</span>
          </span>
          <Copy text={urlOf(made.code)} label="Copy pay link" />
        </Banner>
      )}
      <Card
        title="Your invoices"
        flush
        actions={
          <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-0.5" role="tablist" aria-label="Show">
            {FILTERS.map(f => {
              const n = f.value === 'all' ? invoices.length : states.filter(f.match).length
              return (
                <button
                  key={f.value}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs transition-[background-color,color,box-shadow] duration-150',
                    filter === f.value ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {f.label}
                  <span className="tabular-nums opacity-60">{n}</span>
                </button>
              )
            })}
          </div>
        }
      >
        {error ? (
          <p className="p-4 text-sm text-destructive">{error}</p>
        ) : !data ? (
          <p className="p-4 text-sm text-muted-foreground">Loading…</p>
        ) : invoices.length === 0 ? (
          <div className="grid place-items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
              <ReceiptIcon className="size-5" />
            </span>
            <div>
              <p className="text-sm font-medium">No invoices yet</p>
              <p className="text-sm text-muted-foreground">Create one, then send its pay link to the customer.</p>
            </div>
            <Button onClick={() => setCreating(true)} disabled={preview}>
              <PlusIcon /> New invoice
            </Button>
          </div>
        ) : shown.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-muted-foreground">
            No {FILTERS.find(f => f.value === filter)?.label.toLowerCase()} invoices.
          </p>
        ) : (
          <ul className="divide-y">
            {shown.map(l => (
              <InvoiceRow key={l.code} link={l} now={now} onChanged={() => void reload()} />
            ))}
          </ul>
        )}
      </Card>
      <Dialog
        open={creating}
        onOpenChange={setCreating}
        title="New invoice"
        description="Paid in USDC on Base Sepolia (testnet), once."
        className="max-w-2xl"
      >
        {creating && (
          <NewInvoice
            existing={invoices}
            onCancel={() => setCreating(false)}
            onDone={l => {
              setMade(l)
              setCreating(false)
              setFilter('all')
              void reload()
            }}
          />
        )}
      </Dialog>
    </>
  )
}
