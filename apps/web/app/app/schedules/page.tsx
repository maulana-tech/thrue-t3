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
import {
  CalendarDaysIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Columns3Icon,
  FilterIcon,
  ListIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { type DragEvent, type FormEvent, useCallback, useMemo, useState } from 'react'
import { Field, Submit, TextInput, useAction, useLoad } from '@/components/form'
import { Banner, Empty, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Choice } from '@/components/ui/choice'
import { Confirm } from '@/components/ui/confirm'
import { Dialog } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { toast } from '@/components/ui/toast'
import { addMonths, DAY, fmt, hhmm, type Occurrence, occurrences, startOfDay, startOfMonth, startOfWeek } from '@/lib/calendar'
import { explain, label } from '@/lib/text'
import { cn } from '@/lib/utils'

const TONE = { allowed: 'ok', approved: 'ok', approval_required: 'warn', denied: 'bad', rejected: 'neutral', expired: 'neutral' } as const
/** 49.000000 reads as 49.00. */
const money = (minor: number, currency: string) => `${fromMinor(minor, decimalsOf(currency)).replace(/(\.\d\d\d*?)0+$/, '$1')} ${currency}`
const total = (s: Schedule) => s.lines.reduce((sum, l) => sum + l.amount_minor, 0)
const payee = (s: Schedule) => (s.lines.length === 1 ? s.lines[0]!.counterparty : `${s.lines.length} people`)
const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
/** `datetime-local` is read as UTC, as every time on this page. */
const toUnix = (local: string) => Math.floor(Date.parse(`${local}:00Z`) / 1000)
const toLocal = (t: number) => new Date(t * 1000).toISOString().slice(0, 16)

type View = 'month' | 'week' | 'list'
type Status = 'active' | 'paused' | 'ended'
const EVERY: { value: Every; label: string }[] = [
  { value: 'once', label: 'Once' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
]
const STATUS: { value: Status; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'paused', label: 'Paused' },
  { value: 'ended', label: 'Ended' },
]
const statusOf = (s: Schedule): Status => (s.next_at === null ? 'ended' : s.paused ? 'paused' : 'active')
const CHIP: Record<Occurrence['state'], string> = {
  upcoming: 'bg-primary text-primary-foreground',
  due: 'bg-warn text-warn-foreground ring-2 ring-warn/40',
  paused: 'bg-muted text-muted-foreground line-through decoration-1',
  done: 'bg-info text-info-foreground',
}
const DOT: Record<Occurrence['state'], string> = {
  upcoming: 'bg-primary',
  due: 'bg-warn-foreground',
  paused: 'bg-muted-foreground/50',
  done: 'bg-info-foreground/60',
}

function ScheduleForm({ initial, onDone }: { initial?: number; onDone: (startAt: number) => void }) {
  const { call, preview } = useSession()
  const [name, setName] = useState('')
  const [counterparty, setCounterparty] = useState('')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('USDC')
  const [every, setEvery] = useState<Every>('monthly')
  const [start, setStart] = useState(() => toLocal(initial ?? Math.floor(Date.now() / 1000) + 3600))
  const save = useAction(async () => {
    let amount_minor: number
    try {
      amount_minor = toMinor(amount, decimalsOf(currency))
    } catch {
      throw new Error(`Write the amount like 49.00, with at most ${decimalsOf(currency)} decimals`)
    }
    const input: ScheduleInput = {
      id: `${slug(name) || 'payment'}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      purpose: 'vendor',
      currency,
      every,
      start_at: toUnix(start),
      lines: [{ counterparty, amount_minor }],
    }
    await setSchedule(call, input)
    toast.ok(
      'Schedule added',
      `${name}, ${EVERY.find(e => e.value === every)?.label.toLowerCase()} from ${fmt(toUnix(start), { day: 'numeric', month: 'short' })}`,
    )
    onDone(input.start_at)
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void save.start()
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field label="What for" htmlFor="name">
        <TextInput
          id="name"
          required
          maxLength={80}
          readOnly={preview}
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="Cloud hosting"
          autoFocus
        />
      </Field>
      <Field label="Pay to" htmlFor="counterparty" hint="As it is on your allowlist: a name or a 0x wallet.">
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
      <div className="grid grid-cols-[1fr_7rem] gap-3">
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
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Repeat" htmlFor="every">
          <Choice id="every" disabled={preview} value={every} onChange={setEvery} options={EVERY} />
        </Field>
        <Field label="First run (UTC)" htmlFor="start">
          <TextInput id="start" type="datetime-local" required readOnly={preview} value={start} onChange={e => setStart(e.target.value)} />
        </Field>
      </div>
      <p className="text-xs text-muted-foreground">Each run is checked against your policy and the sanctions list of that moment.</p>
      {save.error && (
        <Banner tone="bad" role="alert">
          {save.error}
        </Banner>
      )}
      <Submit pending={save.pending} done={save.done} disabled={preview} icon={<PlusIcon />} className="justify-self-end">
        Add schedule
      </Submit>
    </form>
  )
}

/** One run on the calendar: a chip that shows its details on hover and can be dragged when it is the next run. */
function Chip({
  o,
  compact,
  onOpen,
  onDrag,
}: {
  o: Occurrence
  compact?: boolean
  onOpen: () => void
  onDrag: (o: Occurrence | null) => void
}) {
  const s = o.schedule
  const movable = o.next && o.state !== 'done'
  return (
    <div className="group/chip relative">
      <button
        type="button"
        draggable={movable}
        onDragStart={(e: DragEvent) => {
          e.dataTransfer.effectAllowed = 'move'
          onDrag(o)
        }}
        onDragEnd={() => onDrag(null)}
        onClick={onOpen}
        className={cn(
          'flex w-full items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium transition-[transform,box-shadow] duration-150 animate-in fade-in-0 slide-in-from-top-1 hover:z-10 hover:scale-[1.03] hover:shadow-md',
          CHIP[o.state],
          movable && 'cursor-grab active:cursor-grabbing',
        )}
      >
        {!compact && <span className="shrink-0 tabular-nums opacity-80">{hhmm(o.at)}</span>}
        <span className="truncate">{s.name}</span>
      </button>
      <div className="pointer-events-none absolute top-full left-0 z-40 mt-1 hidden w-64 rounded-xl border bg-popover p-3 text-popover-foreground shadow-xl group-hover/chip:block group-hover/chip:animate-in group-hover/chip:fade-in-0 group-hover/chip:slide-in-from-top-1">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-medium leading-tight">{s.name}</p>
          <span className={cn('mt-1 size-2.5 shrink-0 rounded-full', DOT[o.state])} />
        </div>
        <p className="mt-1 text-xs">
          {money(total(s), s.currency)} to <span className="font-mono">{payee(s)}</span>
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {fmt(o.at, { weekday: 'short', day: 'numeric', month: 'short' })}, {hhmm(o.at)} UTC · {label(s.every)}
        </p>
        <p className="mt-2 text-[11px] text-muted-foreground">
          {o.state === 'due'
            ? 'Due now: run it from the bar above.'
            : o.state === 'done'
              ? `Ran: ${label(s.last_run?.decision ?? '')}`
              : o.state === 'paused'
                ? 'Paused'
                : movable
                  ? 'Drag to move this run.'
                  : 'A later run.'}
        </p>
      </div>
    </div>
  )
}

function MonthView({
  cursor,
  now,
  items,
  onOpen,
  onDrop,
  onDrag,
  dragging,
  onNew,
}: {
  cursor: number
  now: number
  items: Occurrence[]
  onOpen: (o: Occurrence) => void
  onDrop: (day: number) => void
  onDrag: (o: Occurrence | null) => void
  dragging: boolean
  onNew: (day: number) => void
}) {
  const first = startOfWeek(startOfMonth(cursor))
  const month = new Date(cursor * 1000).getUTCMonth()
  const days = Array.from({ length: 42 }, (_, i) => first + i * DAY)
  const [over, setOver] = useState<number | null>(null)
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="grid grid-cols-7 border-b bg-muted/40">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => (
          <div key={d} className="px-2 py-2 text-center text-xs font-medium text-muted-foreground">
            <span className="hidden sm:inline">{d}</span>
            <span className="sm:hidden">{d[0]}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map(day => {
          const list = items.filter(o => o.at >= day && o.at < day + DAY)
          const inMonth = new Date(day * 1000).getUTCMonth() === month
          const today = day === startOfDay(now)
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: a drop target; every action also has a button
            <div
              key={day}
              onDragOver={e => {
                e.preventDefault()
                setOver(day)
              }}
              onDragLeave={() => setOver(o => (o === day ? null : o))}
              onDrop={() => {
                setOver(null)
                onDrop(day)
              }}
              className={cn(
                'group/day relative min-h-24 border-r border-b p-1.5 transition-colors [&:nth-child(7n)]:border-r-0 sm:min-h-28',
                !inMonth && 'bg-muted/30 text-muted-foreground',
                dragging && 'hover:bg-info/30',
                over === day && 'bg-info/50 ring-2 ring-primary/40 ring-inset',
              )}
            >
              <div className="mb-1 flex items-center justify-between">
                <span
                  className={cn(
                    'grid size-6 place-items-center rounded-full text-xs tabular-nums',
                    today && 'bg-primary font-semibold text-primary-foreground',
                  )}
                >
                  {new Date(day * 1000).getUTCDate()}
                </span>
                <button
                  type="button"
                  aria-label={`New schedule on ${fmt(day, { day: 'numeric', month: 'long' })}`}
                  onClick={() => onNew(day)}
                  className="grid size-5 place-items-center rounded text-muted-foreground opacity-0 transition-opacity group-hover/day:opacity-100 hover:bg-muted focus-visible:opacity-100"
                >
                  <PlusIcon className="size-3.5" />
                </button>
              </div>
              <div className="grid gap-1">
                {list.slice(0, 3).map(o => (
                  <Chip key={`${o.schedule.id}-${o.at}`} o={o} compact onOpen={() => onOpen(o)} onDrag={onDrag} />
                ))}
                {list.length > 3 && <span className="px-1 text-[10px] text-muted-foreground">+{list.length - 3} more</span>}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function WeekView({
  cursor,
  now,
  items,
  onOpen,
  onDrop,
  onDrag,
}: {
  cursor: number
  now: number
  items: Occurrence[]
  onOpen: (o: Occurrence) => void
  onDrop: (day: number) => void
  onDrag: (o: Occurrence | null) => void
}) {
  const first = startOfWeek(cursor)
  const days = Array.from({ length: 7 }, (_, i) => first + i * DAY)
  return (
    <div className="grid overflow-hidden rounded-xl border bg-card sm:grid-cols-7">
      {days.map(day => {
        const list = items.filter(o => o.at >= day && o.at < day + DAY)
        const today = day === startOfDay(now)
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: a drop target; every action also has a button
          <div
            key={day}
            onDragOver={e => e.preventDefault()}
            onDrop={() => onDrop(day)}
            className="min-h-40 border-b p-2 transition-colors hover:bg-muted/30 sm:min-h-80 sm:border-r sm:border-b-0 sm:last:border-r-0"
          >
            <p className={cn('mb-2 text-xs', today ? 'font-semibold text-primary' : 'text-muted-foreground')}>
              {fmt(day, { weekday: 'short' })}{' '}
              <span className={cn('tabular-nums', today && 'rounded-full bg-primary px-1.5 text-primary-foreground')}>
                {new Date(day * 1000).getUTCDate()}
              </span>
            </p>
            <div className="grid gap-1.5">
              {list.map(o => (
                <Chip key={`${o.schedule.id}-${o.at}`} o={o} onOpen={() => onOpen(o)} onDrag={onDrag} />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function ListView({ items, onOpen }: { items: Occurrence[]; onOpen: (o: Occurrence) => void }) {
  const groups = useMemo(() => {
    const m = new Map<number, Occurrence[]>()
    for (const o of items) m.set(startOfDay(o.at), [...(m.get(startOfDay(o.at)) ?? []), o])
    return [...m.entries()]
  }, [items])
  if (!groups.length) return <Empty title="Nothing in this range">Try another month, or clear the filters.</Empty>
  return (
    <div className="grid gap-5">
      {groups.map(([day, list]) => (
        <section key={day} className="grid gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">
            {fmt(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </h3>
          {list.map(o => (
            <button
              key={`${o.schedule.id}-${o.at}`}
              type="button"
              onClick={() => onOpen(o)}
              className="group flex items-center gap-3 rounded-xl border bg-card p-3 text-left transition-[box-shadow,transform] duration-150 animate-in fade-in-0 slide-in-from-bottom-1 hover:-translate-y-px hover:shadow-md"
            >
              <span className={cn('size-2.5 shrink-0 rounded-full', DOT[o.state])} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium transition-colors group-hover:text-primary">{o.schedule.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {money(total(o.schedule), o.schedule.currency)} to {payee(o.schedule)}
                </span>
              </span>
              <span className="shrink-0 text-right text-xs text-muted-foreground">
                <span className="block tabular-nums">{hhmm(o.at)} UTC</span>
                <span>{o.state === 'due' ? 'Due now' : o.state === 'done' ? 'Ran' : label(o.schedule.every)}</span>
              </span>
            </button>
          ))}
        </section>
      ))}
    </div>
  )
}

function Filter<T extends string>({
  name,
  options,
  value,
  onChange,
}: {
  name: string
  options: { value: T; label: string }[]
  value: T[]
  onChange: (v: T[]) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <FilterIcon /> {name}
          {value.length > 0 && (
            <span className="grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] text-primary-foreground animate-in zoom-in-50">
              {value.length}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-44">
        <DropdownMenuLabel>{name}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {options.map(o => (
          <DropdownMenuCheckboxItem
            key={o.value}
            checked={value.includes(o.value)}
            onCheckedChange={on => onChange(on ? [...value, o.value] : value.filter(v => v !== o.value))}
          >
            {o.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export default function SchedulesPage() {
  const { call, preview } = useSession()
  const { data, error, reload } = useLoad(useCallback(() => listSchedules(call), [call]))
  const now = data?.now ?? Math.floor(Date.now() / 1000)
  const [view, setView] = useState<View>('month')
  const [cursor, setCursor] = useState(() => Math.floor(Date.now() / 1000))
  const [query, setQuery] = useState('')
  const [every, setEvery] = useState<Every[]>([])
  const [status, setStatus] = useState<Status[]>([])
  const [creating, setCreating] = useState<number | null>(null)
  const [open, setOpen] = useState<Occurrence | null>(null)
  const [dragged, setDragged] = useState<Occurrence | null>(null)

  const list = data?.schedules ?? []
  const shown = list.filter(
    s =>
      (!query || `${s.name} ${s.lines.map(l => l.counterparty).join(' ')}`.toLowerCase().includes(query.toLowerCase())) &&
      (!every.length || every.includes(s.every)) &&
      (!status.length || status.includes(statusOf(s))),
  )
  const range: [number, number] =
    view === 'week'
      ? [startOfWeek(cursor), startOfWeek(cursor) + 7 * DAY]
      : view === 'month'
        ? [startOfWeek(startOfMonth(cursor)), startOfWeek(startOfMonth(cursor)) + 42 * DAY]
        : [startOfMonth(cursor), addMonths(cursor, 3)]
  const items = occurrences(shown, range[0], range[1], now)
  const due = list.filter(s => !s.paused && s.next_at !== null && s.next_at <= now)
  const filtering = !!query || every.length > 0 || status.length > 0
  // the soonest run of what the filters keep, for when none falls on the screen
  const next = items.length
    ? null
    : shown.reduce<Schedule | null>((a, s) => (s.next_at !== null && (!a || s.next_at < (a.next_at ?? Infinity)) ? s : a), null)

  const run = useAction(async () => {
    const r = await runDue(call)
    await reload()
    const ok = r.runs.filter(x => x.decision === 'allowed').length
    toast.ok(
      `${r.runs.length} run${r.runs.length === 1 ? '' : 's'} decided`,
      `${ok} allowed${r.still_due ? `, ${r.still_due} still due` : ''}`,
    )
    return r
  })
  const update = useAction(async (s: Schedule, patch: { paused?: boolean; start_at?: number }) => {
    const { id, name, purpose, currency, lines, every: e, end_at } = s
    const start_at = patch.start_at ?? s.next_at ?? now + 3600
    await setSchedule(call, { id, name, purpose, currency, lines, every: e, start_at, end_at, paused: patch.paused ?? s.paused })
    await reload()
  })
  const remove = useAction(async (s: Schedule) => {
    await deleteSchedule(call, s.id)
    toast.info('Schedule deleted', s.name)
    setOpen(null)
    await reload()
  })
  const move = (day: number) => {
    const o = dragged
    setDragged(null)
    if (!o?.next || preview) return
    const at = day + (o.at % DAY)
    if (at === o.at) return
    if (at <= now) return toast.bad('Pick a later day', 'A run cannot be moved into the past.')
    void update
      .start(o.schedule, { start_at: at })
      .then(() => toast.ok(`${o.schedule.name} moved`, `${fmt(at, { weekday: 'short', day: 'numeric', month: 'short' })}, ${hhmm(at)} UTC`))
  }
  const step = (n: number) => setCursor(c => (view === 'week' ? c + n * 7 * DAY : addMonths(c, n) + ((c - startOfMonth(c)) % DAY)))
  const heading =
    view === 'week'
      ? `Week of ${fmt(startOfWeek(cursor), { day: 'numeric', month: 'short', year: 'numeric' })}`
      : fmt(cursor, { month: 'long', year: 'numeric' })

  return (
    <>
      <PageHeader
        label="Pay"
        title="Scheduled payments"
        actions={
          <Button onClick={() => setCreating(now + 3600)} disabled={preview}>
            <PlusIcon /> New schedule
          </Button>
        }
      >
        The enclave decides each run when it is due. Nothing runs by itself: you, or an agent you allowed, ask for what is due.
      </PageHeader>
      {(error ?? update.error ?? run.error ?? remove.error) && (
        <Banner tone="bad" role="alert">
          {error ?? update.error ?? run.error ?? remove.error}
        </Banner>
      )}
      {due.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 animate-in fade-in-0 slide-in-from-top-1">
          <span className="relative flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-warn opacity-60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-warn" />
          </span>
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-medium">
              {due.length} {due.length === 1 ? 'run is' : 'runs are'} due:
            </span>{' '}
            {due.map(s => s.name).join(', ')}
          </p>
          <Button size="sm" disabled={preview || run.pending} onClick={() => run.start()}>
            <RefreshCwIcon className={cn(run.pending && 'animate-spin')} /> Run what is due
          </Button>
        </div>
      )}
      {run.data && run.data.runs.length > 0 && (
        <ul className="grid gap-1.5 rounded-xl border bg-card p-3 text-sm animate-in fade-in-0">
          {run.data.runs.map(r => (
            <li key={r.request_id} className="flex flex-wrap items-center gap-2">
              <Badge tone={TONE[r.decision]}>{label(r.decision)}</Badge>
              <span className="font-medium">{list.find(s => s.id === r.schedule_id)?.name ?? r.schedule_id}</span>
              <span className="text-muted-foreground">{explain(r.reason)}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <h2 key={heading} className="min-w-44 text-xl font-medium tracking-tight animate-in fade-in-0 slide-in-from-left-1">
            {view === 'list' ? `From ${heading}` : heading}
          </h2>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon-sm" aria-label="Earlier" onClick={() => step(-1)}>
              <ChevronLeftIcon />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setCursor(Math.floor(Date.now() / 1000))}>
              Today
            </Button>
            <Button variant="outline" size="icon-sm" aria-label="Later" onClick={() => step(1)}>
              <ChevronRightIcon />
            </Button>
          </div>
        </div>
        <div className="inline-flex w-fit rounded-lg border bg-card p-0.5" role="tablist" aria-label="View">
          {(
            [
              ['month', 'Month', CalendarDaysIcon],
              ['week', 'Week', Columns3Icon],
              ['list', 'List', ListIcon],
            ] as const
          ).map(([v, name, Icon]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors',
                view === v ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="size-4" /> {name}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <SearchIcon className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            aria-label="Search schedules"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search by name or payee"
            className="h-9 w-full rounded-lg border border-input bg-card pr-9 pl-9 text-sm outline-none transition-[border-color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear the search"
              onClick={() => setQuery('')}
              className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded text-muted-foreground animate-in zoom-in-75 hover:bg-muted"
            >
              <XIcon className="size-3.5" />
            </button>
          )}
        </div>
        <Filter name="Repeat" options={EVERY} value={every} onChange={setEvery} />
        <Filter name="Status" options={STATUS} value={status} onChange={setStatus} />
        {filtering && (
          <Button
            variant="ghost"
            size="sm"
            className="animate-in fade-in-0"
            onClick={() => {
              setQuery('')
              setEvery([])
              setStatus([])
            }}
          >
            <XIcon /> Clear
          </Button>
        )}
        <span className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
          {(['upcoming', 'due', 'done', 'paused'] as const).map(s => (
            <span key={s} className="inline-flex items-center gap-1.5">
              <span className={cn('size-2 rounded-full', DOT[s])} /> {s === 'done' ? 'Ran' : s[0]!.toUpperCase() + s.slice(1)}
            </span>
          ))}
        </span>
      </div>

      {!data ? (
        <Empty title={error ? 'Could not be loaded' : 'Loading…'} />
      ) : list.length === 0 ? (
        <Empty title="No schedules yet">
          <Button className="mt-3" onClick={() => setCreating(now + 3600)} disabled={preview}>
            <PlusIcon /> Add the first one
          </Button>
        </Empty>
      ) : (
        next?.next_at != null && (
          <Banner tone="info" className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Nothing runs in this range. Next: {next.name}, {fmt(next.next_at, { day: 'numeric', month: 'long', year: 'numeric' })}.
            </span>
            <Button size="sm" variant="outline" onClick={() => setCursor(next.next_at!)}>
              Go there
            </Button>
          </Banner>
        )
      )}
      {!data || list.length === 0 ? null : view === 'month' ? (
        <MonthView
          cursor={cursor}
          now={now}
          items={items}
          onOpen={setOpen}
          onDrop={move}
          onDrag={setDragged}
          dragging={!!dragged}
          onNew={day => setCreating(Math.max(day + 9 * 3600, now + 3600))}
        />
      ) : view === 'week' ? (
        <WeekView cursor={cursor} now={now} items={items} onOpen={setOpen} onDrop={move} onDrag={setDragged} />
      ) : (
        <ListView items={items} onOpen={setOpen} />
      )}
      <p className="text-xs text-muted-foreground">
        All times are UTC. Drag the next run of a schedule to another day to move it; later runs follow.
      </p>

      <Dialog
        open={creating !== null}
        onOpenChange={o => !o && setCreating(null)}
        title="New schedule"
        description="A payment that repeats, decided by the enclave each time."
      >
        {creating !== null && (
          <ScheduleForm
            initial={creating}
            onDone={startAt => {
              setCreating(null)
              // show the month of its first run, which may be far from the one on screen
              setCursor(startAt)
              void reload()
            }}
          />
        )}
      </Dialog>

      <Dialog
        open={!!open}
        onOpenChange={o => !o && setOpen(null)}
        title={open?.schedule.name ?? ''}
        description={open && `${label(open.schedule.every)} · ${money(total(open.schedule), open.schedule.currency)}`}
        footer={
          open && (
            <>
              <Confirm
                title={`Delete ${open.schedule.name}?`}
                body="No more runs. Past decisions stay in your history."
                action="Delete"
                onConfirm={() => void remove.start(open.schedule)}
              >
                <Button variant="ghost" className="mr-auto text-destructive" disabled={preview || remove.pending}>
                  <Trash2Icon /> Delete
                </Button>
              </Confirm>
              {open.schedule.next_at !== null && (
                <Button
                  variant="outline"
                  disabled={preview || update.pending}
                  onClick={async () => {
                    const s = open.schedule
                    await update.start(s, { paused: !s.paused })
                    toast.info(s.paused ? `${s.name} resumed` : `${s.name} paused`)
                    setOpen(null)
                  }}
                >
                  {open.schedule.paused ? <PlayIcon /> : <PauseIcon />} {open.schedule.paused ? 'Resume' : 'Pause'}
                </Button>
              )}
            </>
          )
        }
      >
        {open && (
          <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Pay to</dt>
            <dd className="grid gap-0.5">
              {open.schedule.lines.map(l => (
                <span key={l.counterparty} className="flex justify-between gap-3">
                  <span className="truncate font-mono text-xs">{l.counterparty}</span>
                  <span className="tabular-nums">{money(l.amount_minor, open.schedule.currency)}</span>
                </span>
              ))}
            </dd>
            <dt className="text-muted-foreground">This run</dt>
            <dd>
              {fmt(open.at, { weekday: 'long', day: 'numeric', month: 'long' })}, {hhmm(open.at)} UTC
            </dd>
            <dt className="text-muted-foreground">Next run</dt>
            <dd>
              {open.schedule.next_at
                ? `${fmt(open.schedule.next_at, { day: 'numeric', month: 'short', year: 'numeric' })}, ${hhmm(open.schedule.next_at)} UTC`
                : 'None'}
            </dd>
            <dt className="text-muted-foreground">Runs so far</dt>
            <dd>{open.schedule.runs}</dd>
            {open.schedule.last_run && (
              <>
                <dt className="text-muted-foreground">Last run</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <Badge tone={TONE[open.schedule.last_run.decision]}>{label(open.schedule.last_run.decision)}</Badge>
                  <span className="text-xs text-muted-foreground">{explain(open.schedule.last_run.reason)}</span>
                </dd>
              </>
            )}
          </dl>
        )}
      </Dialog>
    </>
  )
}
