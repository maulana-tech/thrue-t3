'use client'
import { listPayments, mayPay, type Receipt, requestPayment } from '@thrue/ops-guard'
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  ClipboardPasteIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileUpIcon,
  HistoryIcon,
  Loader2Icon,
  PlusIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  Trash2Icon,
  WalletIcon,
} from 'lucide-react'
import NextLink from 'next/link'
import { type ChangeEvent, type ClipboardEvent, type FormEvent, useCallback, useMemo, useRef, useState } from 'react'
import { Field, Submit, TextArea, TextInput, useAction, useLoad } from '@/components/form'
import { Banner, Card, Empty, PageHeader, Stat } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { toast } from '@/components/ui/toast'
import { money, short } from '@/lib/links'
import {
  centsOf,
  checkDrafts,
  confirmPayout,
  type Draft,
  listPayouts,
  loadNames,
  loadTeam,
  type Payout,
  parsePeople,
  SAMPLE_CSV,
  saveNames,
  saveTeam,
} from '@/lib/payroll'
import { errorText, explain } from '@/lib/text'
import { cn } from '@/lib/utils'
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

let draftId = 0
const blank = (): Draft => ({ id: ++draftId, name: '', wallet: '', amount: '' })
const fromPeople = (text: string): Draft[] =>
  parsePeople(text).map(p => ({ id: ++draftId, name: p.name, wallet: p.wallet, amount: p.amount }))
const monthName = (period: string) => {
  const d = new Date(`${period}-01T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? period : d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}
const cell =
  'h-9 w-full min-w-0 rounded-md border border-transparent bg-transparent px-2.5 text-sm transition-[border-color,background-color,box-shadow] outline-none placeholder:text-muted-foreground/70 hover:border-input focus:border-ring focus:bg-card focus:ring-3 focus:ring-ring/30 aria-invalid:border-destructive/60 aria-invalid:bg-destructive/5'

function NewRun({ onMade }: { onMade: (r: Receipt) => void }) {
  const { call, did, preview } = useSession()
  const [period, setPeriod] = useState(thisMonth())
  const [rows, setRows] = useState<Draft[]>(() => (preview ? fromPeople(SAMPLE_CSV) : [blank(), blank(), blank()]))
  const [touched, setTouched] = useState(false)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const team = useMemo(() => (typeof window === 'undefined' ? [] : loadTeam(did)), [did])
  const { errors, filled } = useMemo(() => checkDrafts(rows), [rows])
  const total = filled.reduce((n, r) => n + (centsOf(r.amount) ?? 0), 0)
  const set = (id: number, patch: Partial<Draft>) => setRows(rs => rs.map(r => (r.id === id ? { ...r, ...patch } : r)))
  const remove = (id: number) => setRows(rs => (rs.length > 1 ? rs.filter(r => r.id !== id) : [blank()]))
  const fill = (drafts: Draft[], how: string) => {
    if (!drafts.length) return toast.bad('Nothing to add', 'Each line needs a name, a wallet and an amount.')
    setRows([...drafts, blank()])
    toast.ok(`${drafts.length} ${drafts.length === 1 ? 'person' : 'people'} added`, how)
  }

  const check = useAction(async () => {
    setTouched(true)
    if (!filled.length) throw new Error('Add at least one person.')
    if (errors.size) throw new Error(`Fix the ${errors.size === 1 ? 'row' : `${errors.size} rows`} marked in red first.`)
    if (filled.length > 100) throw new Error('A payroll batch takes up to 100 people.')
    const request_id = `payroll-${period.replace(/[^0-9a-z-]/gi, '')}-${randomId()}`
    const { receipt } = await requestPayment(call, {
      request_id,
      purpose: 'payroll',
      reference: period.trim(),
      currency: 'USDC',
      lines: filled.map(r => ({ counterparty: r.wallet.trim().toLowerCase(), amount_minor: centsOf(r.amount) ?? 0 })),
    })
    saveNames(
      did,
      request_id,
      filled.map(r => r.name.trim()),
    )
    saveTeam(
      did,
      filled.map(({ name, wallet, amount }) => ({ name, wallet, amount })),
    )
    onMade(receipt)
  })
  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) fill(fromPeople(await file.text()), file.name)
    e.target.value = ''
  }
  const template = () => {
    const url = URL.createObjectURL(new Blob([SAMPLE_CSV], { type: 'text/csv' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'payroll-template.csv' })
    a.click()
    URL.revokeObjectURL(url)
  }
  /** Pasting several lines into a row, as from a spreadsheet, fills the table. */
  const pasteRows = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text')
    if (!text.includes('\n')) return
    e.preventDefault()
    fill(fromPeople(text), 'Pasted from the clipboard')
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void check.start()
  }
  const show = (id: number) => (touched ? errors.get(id) : undefined)

  return (
    <Card
      title="New payroll"
      description="Paid in USDC on Base Sepolia from your own wallet, after your policy clears the batch. Names stay in this browser."
    >
      <form onSubmit={submit} className="grid gap-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <Field label="Pay period" htmlFor="period" hint="A period is cleared once.">
            <input
              id="period"
              type="month"
              required
              value={period}
              onChange={e => setPeriod(e.target.value)}
              disabled={preview}
              className="h-9 rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            {team.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                disabled={preview}
                onClick={() =>
                  fill(
                    team.map(t => ({ id: ++draftId, ...t })),
                    'The same people as last time',
                  )
                }
              >
                <HistoryIcon /> Last run’s people
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={preview}>
                  <FileUpIcon /> Import
                  <ChevronDownIcon className="transition-transform duration-200 group-aria-expanded/button:rotate-180" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuItem asChild>
                  <label className="cursor-pointer">
                    <FileUpIcon /> Upload a CSV file
                    <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={upload} />
                  </label>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setPasteOpen(true)}>
                  <ClipboardPasteIcon /> Paste from a spreadsheet
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={template}>
                  <DownloadIcon /> Download the template
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {pasteOpen && (
          <div className="grid gap-3 rounded-xl border border-dashed bg-muted/40 p-4 animate-in fade-in-0 slide-in-from-top-2 duration-200">
            <p className="text-sm">
              Copy the three columns from Excel or Google Sheets, <span className="font-medium">name, wallet, amount</span>, and paste them
              here.
            </p>
            <TextArea
              aria-label="Rows from a spreadsheet"
              rows={4}
              autoFocus
              value={pasteText}
              onChange={e => setPasteText(e.target.value)}
              className="font-mono text-xs"
              placeholder={SAMPLE_CSV.split('\n').slice(1).join('\n')}
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() => {
                  fill(fromPeople(pasteText), 'From the spreadsheet')
                  setPasteText('')
                  setPasteOpen(false)
                }}
              >
                Add these people
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPasteOpen(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border">
          <div className="min-w-[38rem]">
            <div className="grid grid-cols-[2rem_1fr_1.4fr_9rem_2.25rem] items-center gap-2 border-b bg-muted/40 px-2 py-2 text-xs text-muted-foreground">
              <span className="text-center">#</span>
              <span className="px-2.5">Name</span>
              <span className="px-2.5">Wallet address</span>
              <span className="px-2.5 text-right">Amount, USDC</span>
              <span />
            </div>
            <ul>
              {rows.map((r, i) => {
                const e = show(r.id)
                return (
                  <li
                    key={r.id}
                    className="group/row grid gap-0.5 border-b px-2 py-1.5 last:border-0 animate-in fade-in-0 slide-in-from-top-1 duration-200"
                  >
                    <div className="grid grid-cols-[2rem_1fr_1.4fr_9rem_2.25rem] items-center gap-2">
                      <span className="text-center text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                      <input
                        aria-label={`Person ${i + 1} name`}
                        aria-invalid={!!e?.name}
                        className={cell}
                        placeholder={i === 0 ? 'Ana Putri' : 'Name'}
                        value={r.name}
                        readOnly={preview}
                        onChange={ev => set(r.id, { name: ev.target.value })}
                        onPaste={pasteRows}
                      />
                      <input
                        aria-label={`Person ${i + 1} wallet`}
                        aria-invalid={!!e?.wallet}
                        className={cn(cell, 'font-mono text-xs')}
                        placeholder={i === 0 ? '0x1a2b…' : '0x…'}
                        spellCheck={false}
                        value={r.wallet}
                        readOnly={preview}
                        onChange={ev => set(r.id, { wallet: ev.target.value.trim() })}
                      />
                      <input
                        aria-label={`Person ${i + 1} amount`}
                        aria-invalid={!!e?.amount}
                        className={cn(cell, 'text-right tabular-nums')}
                        placeholder={i === 0 ? '2500.00' : '0.00'}
                        inputMode="decimal"
                        value={r.amount}
                        readOnly={preview}
                        onChange={ev => set(r.id, { amount: ev.target.value })}
                        onKeyDown={ev => {
                          // Enter on the last amount starts the next person
                          if (ev.key === 'Enter' && i === rows.length - 1) {
                            ev.preventDefault()
                            setRows(rs => [...rs, blank()])
                          }
                        }}
                      />
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove person ${i + 1}`}
                        className="text-muted-foreground opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100"
                        disabled={preview}
                        onClick={() => remove(r.id)}
                      >
                        <Trash2Icon />
                      </Button>
                    </div>
                    {e && (
                      <p className="pl-10 text-xs text-destructive animate-in fade-in-0">
                        {[e.name, e.wallet, e.amount].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="-mt-2 justify-self-start"
          disabled={preview || rows.length >= 100}
          onClick={() => setRows(rs => [...rs, blank()])}
        >
          <PlusIcon /> Add a person
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/50 px-4 py-3">
          <div className="text-sm">
            <p className="text-xs text-muted-foreground">{monthName(period)}</p>
            <p>
              {filled.length} {filled.length === 1 ? 'person' : 'people'} ·{' '}
              <span key={total} className="inline-block font-medium tabular-nums animate-in fade-in-0 zoom-in-95 duration-200">
                {money(total, 'USDC')}
              </span>
              {touched && errors.size > 0 && <span className="text-destructive"> · {errors.size} to fix</span>}
            </p>
          </div>
          <Submit pending={check.pending} disabled={preview || !filled.length} icon={<ShieldCheckIcon />}>
            Check with your policy
          </Submit>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">
          Nothing is paid yet. Your policy decides on the whole batch first; then you pay each person from your wallet.
        </p>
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
  const waiting = useRef<AbortController | null>(null)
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
    const stop = new AbortController()
    waiting.current = stop
    try {
      for (const line of lines) {
        const l = receipt.lines[line]!
        setBusy({ line, text: 'Connect your wallet…' })
        const tx = await sendUsdc(l.counterparty, l.amount_minor, text => setBusy({ line, text }), undefined, stop.signal)
        await confirm(line, tx)
        await reload()
      }
    } catch (e) {
      setFailure(errorText(e))
    } finally {
      waiting.current = null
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
            <span className="flex flex-wrap items-center gap-2">
              <Button onClick={() => void payLines(unpaid)} disabled={!!busy || preview || !browserWallet()}>
                {busy ? <Loader2Icon className="animate-spin" /> : <WalletIcon />}
                {busy ? `Row ${busy.line + 1}: ${busy.text}` : `Pay ${unpaid.length} from my wallet`}
              </Button>
              {busy && waiting.current && (
                <Button variant="outline" onClick={() => waiting.current?.abort()}>
                  Stop waiting
                </Button>
              )}
            </span>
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
      <PageHeader label="Pay" title="Payroll">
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
