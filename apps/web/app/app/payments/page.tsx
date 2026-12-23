'use client'
import {
  decimalsOf,
  fromMinor,
  listPayments,
  type PaymentRequest,
  type Purpose,
  type Receipt,
  requestPayment,
  resolvePayment,
  toMinor,
} from '@thrue/ops-guard'
import { newRequestId } from '@thrue/t3n/call'
import { CheckIcon, SendIcon, XIcon } from 'lucide-react'
import Link from 'next/link'
import { type FormEvent, useCallback, useRef, useState } from 'react'
import { Field, Submit, TextInput, useAction, useLoad } from '@/components/form'
import { Banner, Card, Empty, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/ui/confirm'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { explain, formatTime, label, tidy } from '@/lib/text'
import { cn } from '@/lib/utils'

const TONE = { allowed: 'ok', approved: 'ok', approval_required: 'warn', denied: 'bad', rejected: 'neutral', expired: 'neutral' } as const
const money = (minor: number, currency: string) => `${tidy(fromMinor(minor, decimalsOf(currency)))} ${currency}`

const KINDS: { value: Purpose; label: string; hint: string }[] = [
  { value: 'vendor', label: 'Vendor', hint: 'A bill or a supplier' },
  { value: 'invoice', label: 'Invoice', hint: 'An invoice you got' },
]

function RequestForm({ onDone }: { onDone: () => void }) {
  const { call, preview } = useSession()
  const [purpose, setPurpose] = useState<Purpose>('vendor')
  const [reference, setReference] = useState('')
  const [currency, setCurrency] = useState('USDC')
  const [to, setTo] = useState(preview ? 'pt-contoh-maju' : '')
  const [amount, setAmount] = useState(preview ? '4800.00' : '')
  // the same payment keeps its id when it is sent again after a failure, so it cannot be counted twice
  const last = useRef<{ content: string; id: string } | null>(null)
  const { pending, data, error, start } = useAction(async () => {
    let amount_minor: number
    try {
      amount_minor = toMinor(amount, decimalsOf(currency))
    } catch {
      throw new Error(`Write the amount like 1250.50, with at most ${decimalsOf(currency)} decimals`)
    }
    const payment: Omit<PaymentRequest, 'request_id'> = {
      purpose,
      currency,
      lines: [{ counterparty: to.trim(), amount_minor }],
      ...(reference.trim() ? { reference } : {}),
    }
    const content = JSON.stringify(payment)
    if (last.current?.content !== content) last.current = { content, id: newRequestId() }
    const result = await requestPayment(call, { request_id: last.current.id, ...payment })
    last.current = null
    const r = result.receipt
    onDone()
    return r
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void start()
  }
  return (
    <Card
      title="Check a payment"
      description="The guard decides against your rules. It does not send money."
      className="lg:sticky lg:top-20"
    >
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          {KINDS.map(k => (
            <button
              key={k.value}
              type="button"
              aria-pressed={purpose === k.value}
              disabled={preview}
              onClick={() => setPurpose(k.value)}
              className={cn(
                'rounded-md px-3 py-1.5 text-left transition-[background-color,box-shadow] duration-150',
                purpose === k.value ? 'bg-card shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="block text-sm font-medium">{k.label}</span>
              <span className="block text-xs text-muted-foreground">{k.hint}</span>
            </button>
          ))}
        </div>
        <Field label="Pay to" htmlFor="pay-to" hint="As it is on your allowlist: a name or a 0x wallet.">
          <TextInput
            id="pay-to"
            required
            maxLength={128}
            readOnly={preview}
            value={to}
            onChange={e => setTo(e.target.value)}
            placeholder="cloud-hosting"
          />
        </Field>
        <div className="grid grid-cols-[1fr_6.5rem] gap-3">
          <Field label="Amount" htmlFor="pay-amount">
            <TextInput
              id="pay-amount"
              required
              inputMode="decimal"
              readOnly={preview}
              value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder="49.00"
              className="tabular-nums"
            />
          </Field>
          <Field label="Currency" htmlFor="currency">
            <TextInput
              id="currency"
              required
              pattern="[A-Z0-9]{2,10}"
              readOnly={preview}
              value={currency}
              onChange={e => setCurrency(e.target.value.toUpperCase())}
              className="font-mono"
            />
          </Field>
        </div>
        <Field label={purpose === 'invoice' ? 'Invoice number' : 'Reference (optional)'} htmlFor="reference">
          <TextInput
            id="reference"
            required={purpose === 'invoice'}
            maxLength={100}
            readOnly={preview}
            value={reference}
            onChange={e => setReference(e.target.value)}
            placeholder={purpose === 'invoice' ? 'INV-2041' : 'What it is for'}
          />
        </Field>
        <Submit pending={pending} disabled={preview} icon={<SendIcon />} className="w-full">
          Check payment
        </Submit>
        {error && (
          <Banner tone="bad" role="alert">
            {error}
          </Banner>
        )}
        {data && (
          <Banner tone={TONE[data.decision] === 'neutral' ? 'muted' : (TONE[data.decision] as 'ok' | 'warn' | 'bad')} role="status">
            <strong className="font-medium">{label(data.decision)}.</strong> {explain(data.reason)}
          </Banner>
        )}
        <p className="border-t pt-4 text-xs text-muted-foreground">
          Paying a team?{' '}
          <Link href="/app/payroll" className="text-primary underline-offset-4 hover:underline">
            Use Payroll
          </Link>{' '}
          to check many people at once.
        </p>
      </form>
    </Card>
  )
}

function Who({ r }: { r: Receipt }) {
  return (
    <>
      <span className="block">{r.lines.length === 1 ? r.lines[0].counterparty : `${r.lines.length} people`}</span>
      <span className="text-xs text-muted-foreground">
        {label(r.purpose)}
        {r.reference && ` · ${r.reference}`}
      </span>
    </>
  )
}

export default function PaymentsPage() {
  const { call, preview } = useSession()
  const { data, error, reload } = useLoad(useCallback(() => listPayments(call, { limit: 50 }), [call]))
  const resolve = useAction(async (r: Receipt, approve: boolean) => {
    await resolvePayment(call, r.request_id, approve)
    await reload()
  })
  const all = data?.decisions ?? []
  const waiting = all.filter(r => r.decision === 'approval_required')
  return (
    <>
      <PageHeader label="Pay" title="Payments, checked before they happen">
        Each request is checked against your policy, the sanctions list and today's total. Agents can ask; only you can approve.
      </PageHeader>
      {(error ?? resolve.error) && (
        <Banner tone="bad" role="alert">
          {error ?? resolve.error}
        </Banner>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 gap-6">
          <Card
            title={
              <span className="inline-flex items-center gap-2">
                Waiting for you
                {waiting.length > 0 && (
                  <span className="grid h-5 min-w-5 place-items-center rounded-full bg-warn-foreground px-1.5 text-[11px] text-background animate-in zoom-in-50">
                    {waiting.length}
                  </span>
                )}
              </span>
            }
            description="Payments above your ask-me amount. They expire after 24 hours."
          >
            {waiting.length ? (
              <ul className="grid gap-3">
                {waiting.map(r => (
                  <li key={r.request_id} className="grid gap-3 rounded-lg border bg-warn/20 p-4 animate-in fade-in-0 slide-in-from-top-1">
                    <div className="flex items-start justify-between gap-4 text-sm">
                      <div className="min-w-0 break-words">
                        <Who r={r} />
                      </div>
                      <span className="text-xl whitespace-nowrap tabular-nums">{money(r.total_minor, r.currency)}</span>
                    </div>
                    {r.lines.length > 1 && (
                      <ul className="grid gap-1 border-t pt-3 text-sm">
                        {r.lines.map((l, i) => (
                          // biome-ignore lint/suspicious/noArrayIndexKey: a receipt's lines never change order
                          <li key={i} className="flex justify-between gap-4">
                            <span className="min-w-0 break-words">{l.counterparty}</span>
                            <span className="tabular-nums">{money(l.amount_minor, r.currency)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="mr-auto text-xs break-all text-muted-foreground">
                        Asked by <span className="font-mono">{r.requested_by.slice(0, 18)}…</span> · {formatTime(r.requested_at)} UTC
                      </p>
                      <Confirm
                        title="Reject this payment?"
                        body="It is refused, and an agent that asked sees the rejection."
                        action="Reject"
                        onConfirm={() => void resolve.start(r, false)}
                      >
                        <Button size="sm" variant="outline" disabled={preview || resolve.pending}>
                          <XIcon /> Reject
                        </Button>
                      </Confirm>
                      <Button size="sm" disabled={preview || resolve.pending} onClick={() => resolve.start(r, true)}>
                        <CheckIcon /> Approve
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex items-center gap-3 rounded-lg border border-dashed px-4 py-5 text-sm text-muted-foreground">
                <CheckIcon className="size-4 text-ok-foreground" /> {data ? 'Nothing to approve. You are up to date.' : 'Loading…'}
              </div>
            )}
          </Card>
          <Card title="Decisions" description="The last 50, newest first." flush={all.length > 0}>
            {all.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time (UTC)</TableHead>
                    <TableHead>To</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Decision</TableHead>
                    <TableHead>Why</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {all.map(r => (
                    <TableRow key={r.request_id}>
                      <TableCell className="whitespace-nowrap text-muted-foreground">{formatTime(r.requested_at)}</TableCell>
                      <TableCell>
                        <Who r={r} />
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap tabular-nums">{money(r.total_minor, r.currency)}</TableCell>
                      <TableCell>
                        <Badge tone={TONE[r.decision]}>{label(r.decision)}</Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{explain(r.reason)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <Empty title={data ? 'No requests yet' : 'Loading…'} />
            )}
          </Card>
        </div>
        <RequestForm onDone={reload} />
      </div>
    </>
  )
}
