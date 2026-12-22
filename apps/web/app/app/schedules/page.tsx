'use client'
import {
  decimalsOf,
  deleteSchedule,
  type Every,
  fromMinor,
  listSchedules,
  runDue,
  type Schedule,
  type ScheduleInput,
  setSchedule,
  toMinor,
} from '@thrue/ops-guard'
import { PauseIcon, PlayIcon, PlusIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react'
import { type FormEvent, useCallback, useState } from 'react'
import { Field, field, Submit, TextInput, useAction, useLoad } from '@/components/form'
import { Banner, Card, Empty, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { explain, formatTime, label } from '@/lib/text'
import { cn } from '@/lib/utils'

const TONE = { allowed: 'ok', approved: 'ok', approval_required: 'warn', denied: 'bad', rejected: 'neutral', expired: 'neutral' } as const
const money = (minor: number, currency: string) => `${fromMinor(minor, decimalsOf(currency))} ${currency}`
const total = (s: Schedule) => s.lines.reduce((sum, l) => sum + l.amount_minor, 0)
const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)

/** `datetime-local` is read as UTC, as every time on this page. */
const toUnix = (local: string) => Math.floor(Date.parse(`${local}:00Z`) / 1000)
const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 16)

function NewSchedule({ onDone }: { onDone: () => Promise<void> }) {
  const { call, preview } = useSession()
  const [name, setName] = useState('')
  const [counterparty, setCounterparty] = useState('')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('USD')
  const [every, setEvery] = useState<Every>('monthly')
  const [start, setStart] = useState(inAnHour)
  const save = useAction(async () => {
    const id = `${slug(name) || 'payment'}-${Math.random().toString(36).slice(2, 6)}`
    let amount_minor: number
    try {
      amount_minor = toMinor(amount, decimalsOf(currency))
    } catch {
      throw new Error(`Write the amount like 49.00, with at most ${decimalsOf(currency)} decimals`)
    }
    const input: ScheduleInput = {
      id,
      name,
      purpose: 'vendor',
      currency,
      every,
      start_at: toUnix(start),
      lines: [{ counterparty, amount_minor }],
    }
    await setSchedule(call, input)
    setName('')
    setCounterparty('')
    setAmount('')
    await onDone()
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void save.start()
  }
  return (
    <Card title="New schedule" description="Each run is checked against the policy and sanctions list of that moment.">
      <form onSubmit={submit} className="grid gap-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Name" htmlFor="name">
            <TextInput
              id="name"
              required
              maxLength={80}
              readOnly={preview}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Cloud hosting"
            />
          </Field>
          <Field label="Counterparty" htmlFor="counterparty">
            <TextInput
              id="counterparty"
              required
              maxLength={128}
              readOnly={preview}
              value={counterparty}
              onChange={e => setCounterparty(e.target.value)}
              placeholder="cloud-hosting"
            />
          </Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Amount" htmlFor="amount">
            <TextInput
              id="amount"
              required
              inputMode="decimal"
              readOnly={preview}
              value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder="49.00"
            />
          </Field>
          <Field label="Currency" htmlFor="sched-currency">
            <TextInput
              id="sched-currency"
              required
              pattern="[A-Z0-9]{2,10}"
              readOnly={preview}
              value={currency}
              onChange={e => setCurrency(e.target.value.toUpperCase())}
            />
          </Field>
          <Field label="Repeat" htmlFor="every">
            <select
              id="every"
              className={cn(field, 'h-9')}
              disabled={preview}
              value={every}
              onChange={e => setEvery(e.target.value as Every)}
            >
              <option value="once">Once</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </Field>
          <Field label="First run (UTC)" htmlFor="start">
            <TextInput
              id="start"
              type="datetime-local"
              required
              readOnly={preview}
              value={start}
              onChange={e => setStart(e.target.value)}
            />
          </Field>
        </div>
        {save.error && (
          <Banner tone="bad" role="alert">
            {save.error}
          </Banner>
        )}
        <Submit pending={save.pending} disabled={preview} icon={<PlusIcon />} className="justify-self-start">
          Add schedule
        </Submit>
      </form>
    </Card>
  )
}

export default function SchedulesPage() {
  const { call, preview } = useSession()
  const { data, error, reload } = useLoad(useCallback(() => listSchedules(call), [call]))
  const run = useAction(async () => {
    const r = await runDue(call)
    await reload()
    return r
  })
  const change = useAction(async (s: Schedule, what: 'pause' | 'resume' | 'delete') => {
    if (what === 'delete') await deleteSchedule(call, s.id)
    else {
      const start_at = s.next_at ?? Math.floor(Date.now() / 1000) + 3600
      const { id, name, purpose, currency, lines, every, end_at } = s
      await setSchedule(call, { id, name, purpose, currency, lines, every, start_at, end_at, paused: what === 'pause' })
    }
    await reload()
  })
  const now = data?.now ?? Math.floor(Date.now() / 1000)
  const list = data?.schedules ?? []
  const due = list.filter(s => !s.paused && s.next_at !== null && s.next_at <= now).length
  return (
    <>
      <PageHeader label="ops-guard" title="Scheduled payments">
        The enclave decides each run when it is due. Nothing runs by itself: you, or an agent you allowed, ask for what is due.
      </PageHeader>
      {(error ?? change.error ?? run.error) && (
        <Banner tone="bad" role="alert">
          {error ?? change.error ?? run.error}
        </Banner>
      )}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card title="Due now" description="Allowed runs are ready to pay. Runs above your threshold wait on the Payments page.">
          <div className="grid gap-4">
            <p className="text-sm">
              {data ? (due ? `${due} ${due === 1 ? 'schedule is' : 'schedules are'} due.` : 'Nothing is due.') : 'Loading…'}
            </p>
            <Button className="justify-self-start" disabled={preview || run.pending || !due} onClick={() => run.start()}>
              <RefreshCwIcon className={cn(run.pending && 'animate-spin')} /> Run what is due
            </Button>
            {run.data && (
              <ul className="grid gap-2 text-sm">
                {run.data.runs.map(r => (
                  <li key={r.request_id} className="flex flex-wrap items-center gap-2">
                    <Badge tone={TONE[r.decision]}>{label(r.decision)}</Badge>
                    <span className="font-medium">{list.find(s => s.id === r.schedule_id)?.name ?? r.schedule_id}</span>
                    <span className="text-muted-foreground">{explain(r.reason)}</span>
                  </li>
                ))}
                {run.data.still_due > 0 && <li className="text-muted-foreground">{run.data.still_due} more are due. Run again.</li>}
              </ul>
            )}
          </div>
        </Card>
        <NewSchedule onDone={reload} />
      </div>
      <Card title="Schedules">
        {list.length ? (
          <ul className="grid gap-4">
            {list.map(s => (
              <li key={s.id} className="grid gap-3 border-b pb-4 last:border-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-center">
                <div className="grid gap-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{s.name}</span>
                    <Badge tone="neutral">{label(s.every)}</Badge>
                    {s.paused && <Badge tone="warn">Paused</Badge>}
                  </div>
                  <span>
                    {money(total(s), s.currency)} to {s.lines.length === 1 ? s.lines[0]!.counterparty : `${s.lines.length} people`}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {s.next_at ? `Next: ${formatTime(s.next_at)} UTC` : 'No more runs'}
                    {s.last_run && ` · Last: ${label(s.last_run.decision)}, ${explain(s.last_run.reason)}`}
                  </span>
                </div>
                <div className="flex gap-2">
                  {s.next_at !== null && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={preview || change.pending}
                      onClick={() => change.start(s, s.paused ? 'resume' : 'pause')}
                    >
                      {s.paused ? <PlayIcon /> : <PauseIcon />} {s.paused ? 'Resume' : 'Pause'}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Delete ${s.name}`}
                    disabled={preview || change.pending}
                    onClick={() => change.start(s, 'delete')}
                  >
                    <Trash2Icon />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title={data ? 'No schedules yet' : 'Loading…'} />
        )}
      </Card>
    </>
  )
}
