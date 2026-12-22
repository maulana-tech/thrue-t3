'use client'
import { listPayments, mayPay, type Receipt, requestPayment } from '@thrue/ops-guard'
import {
  ArrowLeftIcon,
  CheckIcon,
  ExternalLinkIcon,
  FileUpIcon,
  Loader2Icon,
  RefreshCwIcon,
  ShieldCheckIcon,
  WalletIcon,
} from 'lucide-react'
import NextLink from 'next/link'
import { type ChangeEvent, type FormEvent, useCallback, useMemo, useState } from 'react'
import { Field, Submit, TextArea, TextInput, useAction, useLoad } from '@/components/form'
import { Banner, Card, Empty, PageHeader, Stat } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { money, short } from '@/lib/links'
import { confirmPayout, listPayouts, loadNames, type Payout, parsePeople, SAMPLE_CSV, saveNames } from '@/lib/payroll'
import { errorText, explain } from '@/lib/text'
import { browserWallet, EXPLORER_TX, isTx, sendUsdc, untilOnChain } from '@/lib/wallet'

const TONE = { allowed: 'ok', approved: 'ok', approval_required: 'warn', denied: 'bad', rejected: 'neutral', expired: 'neutral' } as const
const DECISION: Record<Receipt['decision'], string> = {
  allowed: 'Cleared',
  approved: 'Approved',
  approval_required: 'Waiting for you',
  denied: 'Denied',
  rejected: 'Rejected',
  expired: 'Expired',
}
const thisMonth = () => new Date().toISOString().slice(0, 7)
const randomId = () => Math.random().toString(36).slice(2, 8)

function NewRun({ onMade }: { onMade: (r: Receipt) => void }) {
  const { call, did, preview } = useSession()
  const [period, setPeriod] = useState(thisMonth())
  const [text, setText] = useState(preview ? SAMPLE_CSV : '')
  const people = useMemo(() => parsePeople(text), [text])
  const bad = people.filter(p => p.error).length
  const total = people.reduce((n, p) => n + (p.amount_minor ?? 0), 0)
  const check = useAction(async () => {
    if (!people.length || bad) throw new Error('Fix the rows marked in red first.')
    if (people.length > 100) throw new Error('A payroll batch takes up to 100 people.')
    const request_id = `payroll-${period.replace(/[^0-9a-z-]/gi, '')}-${randomId()}`
    const { receipt } = await requestPayment(call, {
      request_id,
      purpose: 'payroll',
      reference: period.trim(),
      currency: 'USDC',
      lines: people.map(p => ({ counterparty: p.wallet, amount_minor: p.amount_minor! })),
    })
    saveNames(
      did,
      request_id,
      people.map(p => p.name),
    )
    onMade(receipt)
  })
  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) setText(await file.text())
    e.target.value = ''
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void check.start()
  }
  return (
    <Card
      title="New payroll"
      description="USDC on Base Sepolia. Names stay in this browser; the enclave decides on wallets and amounts."
      actions={
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs hover:bg-muted">
          <FileUpIcon className="size-3.5" /> CSV file
          <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={upload} disabled={preview} />
        </label>
      }
    >
      <form onSubmit={submit} className="grid gap-5">
        <Field label="Period" htmlFor="period" hint="The same period is never cleared twice.">
          <TextInput id="period" required maxLength={40} value={period} onChange={e => setPeriod(e.target.value)} className="max-w-40" />
        </Field>
        <Field
          label="People"
          htmlFor="people"
          hint={
            <>
              One per line: <span className="font-mono">name, wallet, amount</span>. Up to 100.{' '}
              <button type="button" className="underline" onClick={() => setText(SAMPLE_CSV)}>
                Show an example
              </button>
            </>
          }
        >
          <TextArea
            id="people"
            rows={6}
            value={text}
            onChange={e => setText(e.target.value)}
            className="font-mono text-xs"
            placeholder={SAMPLE_CSV}
            readOnly={preview}
          />
        </Field>
        {people.length > 0 && (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Row</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Wallet</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Check</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {people.map(p => (
                  <TableRow key={p.row}>
                    <TableCell className="text-muted-foreground">{p.row}</TableCell>
                    <TableCell>{p.name || '–'}</TableCell>
                    <TableCell className="font-mono text-xs" title={p.wallet}>
                      {p.wallet ? short(p.wallet) : '–'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {p.amount_minor ? money(p.amount_minor, '') : p.amount || '–'}
                    </TableCell>
                    <TableCell>
                      {p.error ? (
                        <span className="text-xs text-destructive">{p.error}</span>
                      ) : (
                        <CheckIcon className="size-4 text-primary" aria-label="ok" />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            {people.length} {people.length === 1 ? 'person' : 'people'} · <span className="font-medium">{money(total, 'USDC')}</span>
            {bad > 0 && <span className="text-destructive"> · {bad} to fix</span>}
          </p>
          <Submit pending={check.pending} disabled={preview || !people.length || bad > 0} icon={<ShieldCheckIcon />}>
            Check with your policy
          </Submit>
        </div>
        {check.error && (
          <Banner tone="bad" role="alert">
            {check.error}
          </Banner>
        )}
      </form>
    </Card>
  )
}

function Run({ receipt, onBack }: { receipt: Receipt; onBack: () => void }) {
  const { call, did, preview } = useSession()
  const names = useMemo(() => loadNames(did, receipt.request_id), [did, receipt.request_id])
  const load = useCallback(() => listPayouts(call, receipt.request_id), [call, receipt.request_id])
  const { data, error, reload } = useLoad(load)
  const paid = useMemo(() => new Map<number, Payout>((data?.payouts ?? []).map(p => [p.line, p])), [data])
  const [busy, setBusy] = useState<{ line: number; text: string } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [pasting, setPasting] = useState<number | null>(null)
  const [pasted, setPasted] = useState('')
  const open = mayPay(receipt)
  const issues = new Map(receipt.issues.map(i => [i.line, i.reason]))
  const unpaid = receipt.lines.map((_, i) => i).filter(i => !paid.has(i))

  const confirm = async (line: number, tx: string) => {
    setBusy({ line, text: 'Waiting for the chain…' })
    const r = await untilOnChain(() => confirmPayout(call, receipt.request_id, line, tx))
    if (r.status !== 'ok') throw new Error(`Row ${line + 1}: ${explain(r.code)}`)
  }
  const payLines = async (lines: number[]) => {
    setFailure(null)
    try {
      for (const line of lines) {
        const l = receipt.lines[line]!
        const tx = await sendUsdc(l.counterparty, l.amount_minor, text => setBusy({ line, text }))
        await confirm(line, tx)
        await reload()
      }
    } catch (e) {
      setFailure(errorText(e))
    } finally {
      setBusy(null)
    }
  }
  const submitPasted = async (e: FormEvent) => {
    e.preventDefault()
    if (pasting === null) return
    if (!isTx(pasted.trim())) return setFailure('A transaction hash is 0x followed by 64 characters.')
    setFailure(null)
    try {
      await confirm(pasting, pasted.trim())
      setPasting(null)
      setPasted('')
      await reload()
    } catch (err) {
      setFailure(errorText(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeftIcon /> All payroll runs
        </Button>
        <Badge tone={TONE[receipt.decision]}>{DECISION[receipt.decision]}</Badge>
        <span className="text-sm text-muted-foreground">
          {receipt.reference} · {receipt.lines.length} people · {money(receipt.total_minor, receipt.currency)}
        </span>
        <Button variant="ghost" size="icon-sm" className="ml-auto" onClick={() => void reload()} aria-label="Refresh">
          <RefreshCwIcon />
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Paid" value={money(data?.paid_minor ?? 0, 'USDC')} hint={`of ${money(receipt.total_minor, 'USDC')}`} />
        <Stat label="People paid" value={`${paid.size} / ${receipt.lines.length}`} />
        <Stat
          label="Policy"
          value={`v${receipt.policy_version}`}
          hint={receipt.screening_version ? `Screened with ${receipt.screening_version}` : 'Not screened'}
        />
      </div>
      {receipt.decision === 'denied' && (
        <Banner tone="bad">{explain(receipt.reason)} Nobody in a denied batch is paid. Fix the rows below, then check a new batch.</Banner>
      )}
      {receipt.decision === 'approval_required' && (
        <Banner tone="warn">
          {explain(receipt.reason)}{' '}
          <NextLink href="/app/payments" className="underline">
            Approve it under Payments
          </NextLink>
          , then come back here to pay.
        </Banner>
      )}
      {(receipt.decision === 'rejected' || receipt.decision === 'expired') && <Banner tone="muted">{explain(receipt.reason)}</Banner>}
      {error && <Banner tone="bad">{error}</Banner>}
      {failure && (
        <Banner tone="bad" role="alert">
          {failure}
        </Banner>
      )}
      <Card
        title="People"
        flush
        actions={
          open &&
          unpaid.length > 0 && (
            <Button onClick={() => void payLines(unpaid)} disabled={!!busy || preview || !browserWallet()}>
              {busy ? <Loader2Icon className="animate-spin" /> : <WalletIcon />}
              {busy ? `Row ${busy.line + 1}: ${busy.text}` : `Pay ${unpaid.length} from my wallet`}
            </Button>
          )
        }
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Wallet</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {receipt.lines.map((l, i) => {
              const p = paid.get(i)
              return (
                <TableRow key={l.counterparty}>
                  <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                  <TableCell>{names[i] || <span className="text-muted-foreground">not in this browser</span>}</TableCell>
                  <TableCell className="font-mono text-xs" title={l.counterparty}>
                    {short(l.counterparty)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{money(l.amount_minor, '')}</TableCell>
                  <TableCell>
                    {p ? (
                      <a
                        href={`${EXPLORER_TX}${p.tx}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs"
                      >
                        <Badge tone="ok">Paid</Badge> <span className="font-mono underline">{short(p.tx)}</span>{' '}
                        <ExternalLinkIcon className="size-3" />
                      </a>
                    ) : issues.has(i) ? (
                      <span className="text-xs text-destructive">{explain(issues.get(i)!)}</span>
                    ) : !open ? (
                      <span className="text-xs text-muted-foreground">–</span>
                    ) : pasting === i ? (
                      <form onSubmit={submitPasted} className="flex gap-1.5">
                        <TextInput
                          autoFocus
                          value={pasted}
                          onChange={e => setPasted(e.target.value)}
                          placeholder="0x… transaction"
                          className="h-8 w-56 font-mono text-xs"
                          aria-label={`Transaction for row ${i + 1}`}
                        />
                        <Button size="sm" type="submit" disabled={!!busy}>
                          Check
                        </Button>
                      </form>
                    ) : (
                      <span className="flex gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void payLines([i])}
                          disabled={!!busy || preview || !browserWallet()}
                        >
                          {busy?.line === i ? <Loader2Icon className="animate-spin" /> : <WalletIcon />} Pay
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setPasting(i)} disabled={!!busy || preview}>
                          Paid elsewhere
                        </Button>
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </Card>
      <p className="text-xs text-muted-foreground">
        Each row is marked paid only when the enclave reads the USDC transfer from the chain: to this wallet, for this amount, after the
        batch was cleared. A transfer counts once.
      </p>
    </div>
  )
}

export default function PayrollPage() {
  const { call } = useSession()
  const [current, setCurrent] = useState<Receipt | null>(null)
  const load = useCallback(() => listPayments(call, { limit: 50 }), [call])
  const { data, error, reload } = useLoad(load)
  const runs = (data?.decisions ?? []).filter(r => r.purpose === 'payroll')
  return (
    <>
      <PageHeader label="ops-guard" title="Payroll">
        Check a whole payroll against your policy and the sanctions list in the enclave, then pay each person from your own wallet. Thrue
        never holds the money.
      </PageHeader>
      {current ? (
        <Run
          receipt={current}
          onBack={() => {
            setCurrent(null)
            void reload()
          }}
        />
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <NewRun onMade={setCurrent} />
          <Card title="Payroll runs" flush>
            {error ? (
              <p className="p-4 text-sm text-destructive">{error}</p>
            ) : !data ? (
              <p className="p-4 text-sm text-muted-foreground">Loading…</p>
            ) : runs.length === 0 ? (
              <div className="p-4">
                <Empty title="No payroll yet">Check your first batch on the left.</Empty>
              </div>
            ) : (
              <ul className="divide-y">
                {runs.map(r => (
                  <li key={r.request_id}>
                    <button
                      type="button"
                      onClick={() => setCurrent(r)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{r.reference}</span>
                        <span className="block text-xs text-muted-foreground">
                          {r.lines.length} people · {money(r.total_minor, r.currency)} ·{' '}
                          {new Date(r.requested_at * 1000).toLocaleDateString()}
                        </span>
                      </span>
                      <Badge tone={TONE[r.decision]}>{DECISION[r.decision]}</Badge>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </>
  )
}
