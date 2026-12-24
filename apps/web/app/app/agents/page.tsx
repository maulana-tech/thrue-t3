'use client'
import { parseEndpoint } from '@thrue/ai-guard/gateway'
import { type AuditEntry, history } from '@thrue/t3n/audit'
import { AGENT_FUNCTIONS, type AgentFunction, LLM_HOST } from '@thrue/t3n/names'
import {
  BotIcon,
  CalendarClockIcon,
  CheckIcon,
  CopyIcon,
  CreditCardIcon,
  type LucideIcon,
  MessageSquareLockIcon,
  MessagesSquareIcon,
  PencilIcon,
  PlusIcon,
  RadarIcon,
  SendIcon,
  ShieldOffIcon,
  Trash2Icon,
} from 'lucide-react'
import { type FormEvent, useCallback, useMemo, useState } from 'react'
import { Field, Submit, TextInput, useAction, useLoad } from '@/components/form'
import { Banner, Card, Empty, PageHeader, Stat } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/ui/confirm'
import { Dialog } from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'
import { formatTime } from '@/lib/text'
import { cn } from '@/lib/utils'

const CAN: Record<AgentFunction, { title: string; body: string; icon: LucideIcon }> = {
  'guard-action': { title: 'Request payments', body: 'Your policy decides. Large ones still wait for you.', icon: SendIcon },
  'run-due': { title: 'Run scheduled payments', body: 'Asks for what is due. It cannot change schedules.', icon: CalendarClockIcon },
  scan: { title: 'Scan code', body: 'Secrets and risky patterns, by line.', icon: RadarIcon },
  'safe-chat': { title: 'Chat with a model', body: 'Redacted turn by turn, with your saved words hidden.', icon: MessagesSquareIcon },
  'safe-llm-call': { title: 'Ask a model', body: 'One redacted task.', icon: MessageSquareLockIcon },
  'card-spend': { title: 'Spend on its card', body: 'Only the card that names it, within the card’s rules.', icon: CreditCardIcon },
  'card-get': { title: 'See its card', body: 'What is left and the rules. No other card.', icon: CreditCardIcon },
  'card-spends': { title: 'See its card’s spends', body: 'Its own card only.', icon: CreditCardIcon },
}
const ORDER: AgentFunction[] = ['guard-action', 'run-due', 'card-spend', 'card-get', 'card-spends', 'scan', 'safe-chat', 'safe-llm-call']
const PRESETS: { title: string; body: string; functions: AgentFunction[] }[] = [
  { title: 'Payments bot', body: 'Requests and scheduled runs', functions: ['guard-action', 'run-due'] },
  { title: 'Card agent', body: 'Spends on the card you give it', functions: ['card-spend', 'card-get', 'card-spends'] },
  { title: 'Code scanner', body: 'For CI or a review bot', functions: ['scan'] },
  { title: 'Assistant', body: 'Chats and tasks with a model', functions: ['safe-chat', 'safe-llm-call'] },
]
// T3N caps a grant at 90 days, and the window starts a minute early
const DAYS = [1, 7, 30, 89]
const NEVER = ['Approve a payment', 'Change your policy or schedules', 'Read your history or your saved words']

const nameOf = (fn: string) => (fn === '*' ? 'Everything' : (CAN[fn as AgentFunction]?.title ?? fn))
const shortDid = (did: string) => `${did.slice(0, 14)}…${did.slice(-6)}`
/** A colour per agent, from its DID, so the same agent looks the same everywhere. */
const hue = (did: string) => [...did.slice(8)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7)

function Copy({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setDone(true)
        toast.ok('Copied')
        setTimeout(() => setDone(false), 1500)
      }}
    >
      {done ? <CheckIcon key="done" className="animate-in zoom-in-50 duration-200" /> : <CopyIcon />}
    </Button>
  )
}

function Ends({ at }: { at: number | null }) {
  if (!at) return <span className="text-xs text-muted-foreground">Ends when T3N expires it</span>
  const left = at - Date.now() / 1000
  const days = Math.max(0, Math.ceil(left / 86_400))
  const share = Math.min(1, Math.max(0, left / (89 * 86_400)))
  return (
    <span className="grid gap-1">
      <span className={cn('text-xs', left < 0 ? 'text-destructive' : 'text-muted-foreground')}>
        {left < 0 ? `Ended ${formatTime(at)} UTC` : `Ends in ${days} day${days === 1 ? '' : 's'}, ${formatTime(at)} UTC`}
      </span>
      <span className="h-1 w-full overflow-hidden rounded-full bg-muted">
        <span className={cn('block h-full rounded-full', days <= 3 ? 'bg-warn' : 'bg-primary')} style={{ width: `${share * 100}%` }} />
      </span>
    </span>
  )
}

export default function AgentsPage() {
  const { agents, preview, did, sponsored, call } = useSession()
  const { data, error, reload } = useLoad(agents.list)
  const recent = useLoad(
    useCallback(
      () => (sponsored || preview ? Promise.resolve({ entries: [] as AuditEntry[] }) : history(call, { limit: 100 })),
      [call, sponsored, preview],
    ),
  )
  const config = useLoad(useCallback(() => fetch('/api/config').then(r => r.json() as Promise<{ tenant_did?: string }>), []))
  const activity = useMemo(() => {
    const m = new Map<string, { count: number; last: number }>()
    for (const e of recent.data?.entries ?? [])
      if (e.agent) {
        const a = m.get(e.agent) ?? { count: 0, last: 0 }
        m.set(e.agent, { count: a.count + 1, last: Math.max(a.last, e.at) })
      }
    return m
  }, [recent.data])
  const [agent, setAgent] = useState('')
  const [functions, setFunctions] = useState<AgentFunction[]>(['guard-action'])
  const [days, setDays] = useState(30)
  const [endpoint, setEndpoint] = useState('')
  const [open, setOpen] = useState(false)
  const edit = (target?: { did: string; functions: string[] }) => {
    setAgent(target?.did ?? '')
    setFunctions(
      target ? (target.functions.filter(f => (AGENT_FUNCTIONS as readonly string[]).includes(f)) as AgentFunction[]) : ['guard-action'],
    )
    setOpen(true)
  }
  const asks = functions.includes('safe-llm-call') || functions.includes('safe-chat')
  const locked = preview || sponsored
  const allow = useAction(async () => {
    if (!functions.length) throw new Error('Choose at least one thing the agent may do.')
    if (agent.trim() === did) throw new Error('This is your own DID. Enter the DID of the agent.')
    const own = asks && endpoint.trim() ? parseEndpoint(endpoint) : undefined
    if (own === null) throw new Error('Enter the model endpoint as an address such as https://api.example.com/v1.')
    await agents.allow(agent.trim(), functions, { days, hosts: own ? [own.host] : [] })
    toast.ok('Agent allowed', `${shortDid(agent.trim())} for ${days} day${days === 1 ? '' : 's'}`)
    setAgent('')
    setOpen(false)
    await reload()
  })
  const revoke = useAction(async (target: string) => {
    await agents.revoke(target)
    toast.info('Access removed', shortDid(target))
    await reload()
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void allow.start()
  }
  const toggle = (fn: AgentFunction) => setFunctions(fs => (fs.includes(fn) ? fs.filter(f => f !== fn) : [...fs, fn]))
  const problem = error ?? revoke.error
  const list = data ?? []
  const soonest = list.map(a => a.expires_at).filter((t): t is number => !!t && t * 1000 > Date.now())
  const snippet = `import { agentCall } from '@thrue/t3n/agent'

const call = agentCall({
  apiKey: process.env.AGENT_API_KEY, // the agent's own key
  tenantDid: '${config.data?.tenant_did ?? 'did:t3n:<gateway tenant>'}',
  ownerDid: '${did}', // you
})

await call('guard-action', {
  request_id: 'inv-2041-a', purpose: 'invoice', reference: 'INV-2041',
  currency: 'USDC', lines: [{ counterparty: 'acme', amount_minor: 120000 }],
})`

  return (
    <>
      <PageHeader
        label="Account"
        title="Agents that act for you"
        actions={
          <Button onClick={() => edit()} disabled={locked}>
            <PlusIcon /> Allow an agent
          </Button>
        }
      >
        An agent does only what you allow here, until the date you choose. Everything it does is in your history, marked as the agent’s.
      </PageHeader>
      {sponsored && (
        <Banner tone="info">
          You signed in to Thrue-T3, which acts for you without a T3N account of your own. To let another agent act for you, sign in with a
          T3N wallet instead.
        </Banner>
      )}
      {problem && (
        <Banner tone="bad" role="alert">
          {problem}
        </Banner>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Agents allowed" value={list.length} icon={<BotIcon />} />
        <Stat
          label="Their recent actions"
          value={[...activity.values()].reduce((n, a) => n + a.count, 0)}
          hint="In your last 100 history entries"
        />
        <Stat
          label="Next access to end"
          value={
            soonest.length
              ? new Date(Math.min(...soonest) * 1000).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'UTC',
                })
              : '–'
          }
        />
      </div>

      <Card title="Allowed agents" description="Each one works only until its date, and only for what you ticked.">
        {list.length ? (
          <ul className="grid gap-3 lg:grid-cols-2">
            {list.map(a => {
              const act = activity.get(a.did)
              return (
                <li
                  key={a.did}
                  className="grid gap-3 rounded-xl border p-4 transition-shadow animate-in fade-in-0 slide-in-from-bottom-1 duration-300 hover:shadow-sm"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="grid size-9 shrink-0 place-items-center rounded-full text-white"
                      style={{ background: `hsl(${hue(a.did)} 65% 45%)` }}
                      aria-hidden
                    >
                      <BotIcon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1">
                        <span className="truncate font-mono text-xs" title={a.did}>
                          {shortDid(a.did)}
                        </span>
                        <Copy text={a.did} label="Copy the agent's DID" />
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {act
                          ? `${act.count} recent action${act.count === 1 ? '' : 's'}, last ${formatTime(act.last)} UTC`
                          : 'No recent actions'}
                      </span>
                    </span>
                    <Button size="sm" variant="ghost" disabled={locked} onClick={() => edit(a)}>
                      <PencilIcon /> Change
                    </Button>
                    <Confirm
                      title="Remove this agent's access?"
                      body="It stops at once. Anything it already did stays in your history."
                      action="Remove access"
                      onConfirm={() => void revoke.start(a.did)}
                    >
                      <Button size="sm" variant="ghost" className="text-destructive" disabled={locked || revoke.pending}>
                        <Trash2Icon /> Remove
                      </Button>
                    </Confirm>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {a.functions.map(f => {
                      const Icon = CAN[f as AgentFunction]?.icon ?? BotIcon
                      return (
                        <span
                          key={f}
                          className="inline-flex items-center gap-1.5 rounded-md bg-info px-2 py-1 text-xs text-info-foreground"
                        >
                          <Icon className="size-3.5" /> {nameOf(f)}
                        </span>
                      )
                    })}
                  </div>
                  {a.hosts.some(h => h !== LLM_HOST) && (
                    <p className="text-xs break-all text-muted-foreground">
                      May also reach {a.hosts.filter(h => h !== LLM_HOST).join(', ')}
                    </p>
                  )}
                  <Ends at={a.expires_at} />
                </li>
              )
            })}
          </ul>
        ) : data ? (
          <div className="grid gap-6 py-4">
            <ol className="grid gap-3 sm:grid-cols-3">
              {[
                ['Create the agent', 'In your Terminal 3 organisation. You get its DID and its own key.'],
                ['Allow it here', 'Pick what it may do and for how long. It gets nothing until you do.'],
                ['Connect it', 'Its code calls the guards with its key, on your behalf. The example is below.'],
              ].map(([t, b], i) => (
                <li key={t} className="grid gap-1 rounded-xl border bg-muted/30 p-4">
                  <span className="grid size-6 place-items-center rounded-full bg-primary text-xs font-medium text-primary-foreground">
                    {i + 1}
                  </span>
                  <span className="mt-1 text-sm font-medium">{t}</span>
                  <span className="text-xs leading-relaxed text-muted-foreground">{b}</span>
                </li>
              ))}
            </ol>
            <Button className="justify-self-center" onClick={() => edit()} disabled={locked}>
              <PlusIcon /> Allow an agent
            </Button>
          </div>
        ) : (
          <Empty title={error ? 'Could not be loaded' : 'Loading…'} />
        )}
      </Card>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={list.some(a => a.did === agent.trim()) ? 'Change what this agent may do' : 'Allow an agent'}
        description="For an agent that already has access, this replaces what it may do."
        className="max-w-2xl"
      >
        <form onSubmit={submit} className="grid gap-5">
          <Field label="Agent DID" htmlFor="agent" hint="You get it when you create the agent in your Terminal 3 organisation.">
            <TextInput
              id="agent"
              required
              pattern="\s*did:t3n:[0-9a-f]{40}\s*"
              title="did:t3n: followed by 40 characters (0-9, a-f)"
              placeholder="did:t3n:…"
              className="font-mono text-xs"
              readOnly={locked}
              value={agent}
              onChange={e => setAgent(e.target.value)}
            />
          </Field>
          <fieldset disabled={locked} className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Start from</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {PRESETS.map(p => {
                const on = p.functions.length === functions.length && p.functions.every(f => functions.includes(f))
                return (
                  <button
                    key={p.title}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setFunctions(p.functions)}
                    className={cn(
                      'rounded-lg border p-2.5 text-left transition-colors disabled:opacity-60',
                      on ? 'border-primary ring-2 ring-ring' : 'hover:border-ring',
                    )}
                  >
                    <span className="block text-sm font-medium">{p.title}</span>
                    <span className="block text-xs text-muted-foreground">{p.body}</span>
                  </button>
                )
              })}
            </div>
          </fieldset>
          <fieldset disabled={locked} className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-medium">It may</legend>
            {ORDER.filter(fn => AGENT_FUNCTIONS.includes(fn)).map(fn => {
              const { title, body, icon: Icon } = CAN[fn]
              const on = functions.includes(fn)
              return (
                <label
                  key={fn}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring',
                    on ? 'border-primary bg-info/40' : 'hover:border-ring',
                  )}
                >
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(fn)} />
                  <Icon className={cn('mt-0.5 size-4 shrink-0', on ? 'text-primary' : 'text-muted-foreground')} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">{title}</span>
                    <span className="text-xs text-muted-foreground">{body}</span>
                  </span>
                  <span
                    className={cn(
                      'grid size-4 shrink-0 place-items-center rounded border',
                      on && 'border-primary bg-primary text-primary-foreground',
                    )}
                  >
                    {on && <CheckIcon className="size-3" />}
                  </span>
                </label>
              )
            })}
          </fieldset>
          <div className="grid gap-1.5 rounded-lg bg-muted/60 p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium">
              <ShieldOffIcon className="size-3.5" /> It can never
            </p>
            <ul className="grid gap-0.5 text-xs text-muted-foreground">
              {NEVER.map(n => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
          {asks && (
            <Field
              label="Own model endpoint (optional)"
              htmlFor="agent-endpoint"
              hint="Only if the agent brings its own provider and key. The built-in model is always allowed."
            >
              <TextInput
                id="agent-endpoint"
                inputMode="url"
                placeholder="https://api.example.com/v1"
                className="font-mono text-xs"
                readOnly={locked}
                value={endpoint}
                onChange={e => setEndpoint(e.target.value)}
              />
            </Field>
          )}
          <fieldset disabled={locked} className="grid gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">For</legend>
            <div className="inline-flex w-fit rounded-lg border p-0.5">
              {DAYS.map(d => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={days === d}
                  onClick={() => setDays(d)}
                  className={cn(
                    'rounded-md px-3 py-1 text-sm transition-colors',
                    days === d ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {d === 1 ? '1 day' : `${d} days`}
                </button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">T3N allows at most 89 days. Allow it again before it ends.</span>
          </fieldset>
          {allow.error && (
            <Banner tone="bad" role="alert">
              {allow.error}
            </Banner>
          )}
          <div className="flex justify-end gap-2 border-t pt-4">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Submit pending={allow.pending} done={allow.done} disabled={locked} icon={<BotIcon />}>
              Allow for {days === 1 ? '1 day' : `${days} days`}
            </Submit>
          </div>
        </form>
      </Dialog>

      <Card
        title="Connect your agent"
        description="The agent pays its calls from its own T3N credits, and a new agent starts with none."
        actions={<Copy text={snippet} label="Copy the example" />}
      >
        <pre className="overflow-x-auto rounded-lg bg-muted p-4 font-mono text-xs leading-relaxed">{snippet}</pre>
      </Card>
    </>
  )
}
