'use client'
import {
  decimalsOf,
  fromMinor,
  type Line,
  listPayments,
  type PaymentRequest,
  type Purpose,
  parsePayroll,
  type Receipt,
  requestPayment,
  resolvePayment,
  toMinor,
} from '@thrue/ops-guard'
import { newRequestId } from '@thrue/t3n/call'
import { CheckIcon, FileUpIcon, SendIcon, XIcon } from 'lucide-react'
import { type FormEvent, useCallback, useRef, useState } from 'react'
import { Field, field, Submit, TextArea, TextInput, useAction, useLoad } from '@/components/form'
import { Banner, Card, Empty, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { explain, formatTime, label } from '@/lib/text'
import { cn } from '@/lib/utils'

const TONE = { allowed: 'ok', approved: 'ok', approval_required: 'warn', denied: 'bad', rejected: 'neutral', expired: 'neutral' } as const
const money = (minor: number, currency: string) => `${fromMinor(minor, decimalsOf(currency))} ${currency}`

/** "name, amount" per line. */
function parseLines(text: string, currency: string): Line[] {
  const rows = text.split('\n').filter(l => l.trim())
  return rows.map((row, i) => {
    const comma = row.lastIndexOf(',')
    const counterparty = row.slice(0, comma).trim()
    if (comma < 0 || !counterparty) throw new Error(`Line ${i + 1} must look like: name, amount`)
    try {
      return { counterparty, amount_minor: toMinor(row.slice(comma + 1), decimalsOf(currency)) }
    } catch {
      throw new Error(`Line ${i + 1}: write the amount like 1250.50, with at most ${decimalsOf(currency)} decimals`)
    }
  })
}

function RequestForm({ onDone }: { onDone: () => void }) {
  const { call, preview } = useSession()
  const [purpose, setPurpose] = useState<Purpose>('vendor')
  const [reference, setReference] = useState('')
  const [currency, setCurrency] = useState('USD')
  const [lines, setLines] = useState(preview ? 'pt-contoh-maju, 4800.00' : '')
  // the same payment keeps its id when it is sent again after a failure, so it cannot be counted twice
  const last = useRef<{ content: string; id: string } | null>(null)
  const { pending, data, error, start } = useAction(async () => {
    const payment: Omit<PaymentRequest, 'request_id'> = {
      purpose,
      currency,
      lines: parseLines(lines, currency),
      ...(reference.trim() ? { reference } : {}),
    }
    const content = JSON.stringify(payment)
    if (last.current?.content !== content) last.current = { content, id: newRequestId() }
    const result = await requestPayment(call, { request_id: last.current.id, ...payment })
    last.current = null
    onDone()
    return result.receipt
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void start()
  }
  const needsReference = purpose === 'invoice' || purpose === 'payroll'
  const [imported, setImported] = useState<{ ok: number; total: number; errors: string[] } | null>(null)
  const importCsv = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 256 * 1024) return setImported({ ok: 0, total: 0, errors: ['The file is larger than 256 KB.'] })
    const rows = parsePayroll(await file.text(), currency)
    const errors = rows.filter(r => r.error).map(r => `Row ${r.row}: ${r.error}`)
    if (rows.length > 100) errors.unshift(`The file has ${rows.length} rows; a payroll batch takes up to 100.`)
    const good = rows.filter(r => r.amount_minor !== undefined)
    if (!errors.length) setLines(good.map(r => `${r.counterparty}, ${fromMinor(r.amount_minor!, decimalsOf(currency))}`).join('\n'))
    setImported({ ok: good.length, total: good.reduce((s, r) => s + r.amount_minor!, 0), errors })
  }
  return (
    <Card title="New request" description="The guard decides. It does not send money.">
      <form onSubmit={submit} className="grid gap-5">
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Kind" htmlFor="purpose">
            <select
              id="purpose"
              className={cn(field, 'h-9')}
              disabled={preview}
              value={purpose}
              onChange={e => setPurpose(e.target.value as Purpose)}
            >
              <option value="vendor">Vendor</option>
              <option value="invoice">Invoice</option>
              <option value="payroll">Payroll</option>
            </select>
          </Field>
          <Field label={purpose === 'payroll' ? 'Period' : 'Reference'} htmlFor="reference">
            <TextInput
              id="reference"
              required={needsReference}
              maxLength={100}
              readOnly={preview}
              value={reference}
              onChange={e => setReference(e.target.value)}
              placeholder={purpose === 'payroll' ? '2026-12' : purpose === 'invoice' ? 'INV-2041' : 'Optional'}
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
            />
          </Field>
        </div>
        <Field
          label={purpose === 'payroll' ? 'People' : 'Counterparty'}
          htmlFor="lines"
          hint={purpose === 'payroll' ? 'One per line: name, amount. Up to 100.' : 'One line: name, amount.'}
        >
          <TextArea
            id="lines"
            required
            rows={purpose === 'payroll' ? 5 : 2}
            readOnly={preview}
            value={lines}
            onChange={e => setLines(e.target.value)}
            placeholder="cloud-hosting, 49.00"
          />
        </Field>
        {purpose === 'payroll' && (
          <div className="grid gap-2">
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-primary">
              <FileUpIcon className="size-4" /> Import a CSV file (name, amount)
              <input
                type="file"
                accept=".csv,text/csv,text/plain"
                className="sr-only"
                disabled={preview}
                onChange={e => {
                  void importCsv(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
            <p className="text-xs text-muted-foreground">The file is read in this browser. Check the rows above before you send them.</p>
            {imported &&
              (imported.errors.length ? (
                <Banner tone="bad" role="alert">
                  Nothing was imported. {imported.errors.slice(0, 5).join(' ')}
                  {imported.errors.length > 5 && ` And ${imported.errors.length - 5} more.`}
                </Banner>
              ) : (
                <Banner tone="ok" role="status">
                  {imported.ok} people, {money(imported.total, currency)} in total.
                </Banner>
              ))}
          </div>
        )}
        <Submit pending={pending} disabled={preview} icon={<SendIcon />} className="justify-self-start">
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
            {data.issues.length > 1 && ` Lines: ${data.issues.map(i => i.line + 1).join(', ')}.`}
          </Banner>
        )}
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
      <PageHeader label="ops-guard" title="Payments, checked before they happen">
        Each request is checked against your policy, the sanctions list and today's total. Agents can ask; only you can approve.
      </PageHeader>
      {(error ?? resolve.error) && (
        <Banner tone="bad" role="alert">
          {error ?? resolve.error}
        </Banner>
      )}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card title="Waiting for you" description="Requests expire after 24 hours.">
          {waiting.length ? (
            <ul className="grid gap-4">
              {waiting.map(r => (
                <li key={r.request_id} className="grid gap-4 rounded-lg border p-4">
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
                  <p className="text-xs break-all text-muted-foreground">
                    Asked by <span className="font-mono">{r.requested_by}</span> on {formatTime(r.requested_at)} UTC
                  </p>
                  <div className="flex gap-2">
                    <Button size="sm" disabled={preview || resolve.pending} onClick={() => resolve.start(r, true)}>
                      <CheckIcon /> Approve
                    </Button>
                    <Button size="sm" variant="outline" disabled={preview || resolve.pending} onClick={() => resolve.start(r, false)}>
                      <XIcon /> Reject
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title={data ? 'Nothing to approve' : 'Loading…'} />
          )}
        </Card>
        <RequestForm onDone={reload} />
      </div>
      <Card title="Decisions" flush={all.length > 0}>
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
    </>
  )
}
