'use client'
import { decimalsOf, fromMinor, getPolicy, type Policy, type Rules, setPolicy, toMinor } from '@thrue/ops-guard'
import { PlusIcon, Trash2Icon } from 'lucide-react'
import { type FormEvent, useCallback, useState } from 'react'
import { useAction, useLoad } from '@/components/form'
import { Banner, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { ChipInput, cell, RowTable, rowGrid, SaveBar, Section, Toggle } from '@/components/settings'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { formatTime, tidy } from '@/lib/text'
import { cn } from '@/lib/utils'

type Row = { id: number; currency: string; approve: string; deny: string; daily: string }
const COLUMNS = [
  ['approve', 'Ask me above'],
  ['deny', 'Refuse above'],
  ['daily', 'Most per day'],
] as const

let rowId = 0
const toRows = (limits: Rules['limits']): Row[] =>
  Object.entries(limits).map(([currency, l]) => {
    const show = (n: number) => tidy(fromMinor(n, decimalsOf(currency)))
    return { id: rowId++, currency, approve: show(l.approve_above), deny: show(l.deny_above), daily: show(l.daily_max) }
  })

const show = (currency: string, n: number) => tidy(fromMinor(n, decimalsOf(currency)))
// zero is a valid threshold: "always ask me" or "never"
const amountOf = (s: string, currency: string) => (/^0+(\.0+)?$/.test(s.trim()) ? 0 : toMinor(s, decimalsOf(currency)))

type CpRow = { id: number; counterparty: string; currency: string; max: string }
type AgentRow = { id: number; agent: string; currency: string; max: string; daily: string }

const money = (s: string, currency: string, what: string) => {
  try {
    return amountOf(s, currency)
  } catch {
    throw new Error(`${what}: ${s || 'an empty amount'} is not an amount in ${currency || 'that currency'}`)
  }
}

function special(cps: CpRow[], agents: AgentRow[]): Pick<Rules, 'counterparty_limits' | 'agent_limits'> {
  const filled = <T extends object>(rows: T[]) => rows.filter(r => Object.entries(r).some(([k, v]) => k !== 'id' && String(v).trim()))
  return {
    counterparty_limits: filled(cps).map(r => {
      const currency = r.currency.trim().toUpperCase()
      if (!r.counterparty.trim()) throw new Error('Per counterparty: a row has no counterparty')
      return { counterparty: r.counterparty.trim(), currency, max_per_payment: money(r.max, currency, `Limit for ${r.counterparty}`) }
    }),
    agent_limits: filled(agents).map(r => {
      const currency = r.currency.trim().toUpperCase()
      const agent = r.agent.trim()
      if (!/^did:t3n:[0-9a-fA-F]{40}$/.test(agent)) throw new Error(`Per agent: ${agent || 'a row'} is not a did:t3n: address`)
      return {
        agent: agent.toLowerCase(),
        currency,
        max_per_payment: money(r.max, currency, 'Agent limit'),
        daily_max: money(r.daily, currency, 'Agent limit'),
      }
    }),
  }
}

function toRules(allowlist: string[], rows: Row[], paused: boolean): Rules {
  const limits: Rules['limits'] = {}
  for (const r of rows) {
    if (!r.currency) throw new Error('A limit row has no currency')
    if (limits[r.currency]) throw new Error(`${r.currency} is listed twice`)
    const amount = (s: string) => amountOf(s, r.currency)
    try {
      limits[r.currency] = { approve_above: amount(r.approve), deny_above: amount(r.deny), daily_max: amount(r.daily) }
    } catch {
      throw new Error(`${r.currency}: write amounts like 1000.00, with at most ${decimalsOf(r.currency)} decimals`)
    }
  }
  return { paused, allowlist, limits }
}

const LIMIT_COLS = [
  { label: 'Currency', className: '6rem' },
  { label: 'Ask me above' },
  { label: 'Refuse above' },
  { label: 'Most per day' },
]
const CP_COLS = [
  { label: 'Counterparty', className: 'minmax(0,2fr)' },
  { label: 'Currency', className: '6rem' },
  { label: 'Most per payment' },
]
const AGENT_COLS = [
  { label: 'Agent DID', className: 'minmax(0,2fr)' },
  { label: 'Currency', className: '6rem' },
  { label: 'Per payment' },
  { label: 'Per day' },
]

function Remove({ onClick, what, disabled }: { onClick: () => void; what: string; disabled?: boolean }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={`Remove ${what}`}
      disabled={disabled}
      onClick={onClick}
      className="text-muted-foreground hover:text-bad-foreground"
    >
      <Trash2Icon />
    </Button>
  )
}

function Add({ onClick, children, disabled }: { onClick: () => void; children: string; disabled?: boolean }) {
  return (
    <Button type="button" variant="outline" size="sm" className="mt-2 justify-self-start" disabled={disabled} onClick={onClick}>
      <PlusIcon /> {children}
    </Button>
  )
}

function Editor({ policy, onSaved, onDiscard }: { policy: Policy | null; onSaved: (saved: Policy) => void; onDiscard: () => void }) {
  const { call, preview } = useSession()
  const r = policy?.rules
  const [allowlist, setAllowlist] = useState<string[]>(r?.allowlist ?? [])
  const [paused, setPaused] = useState(r?.paused ?? false)
  const [cps, setCps] = useState<CpRow[]>(
    (r?.counterparty_limits ?? []).map(l => ({
      id: rowId++,
      counterparty: l.counterparty,
      currency: l.currency,
      max: show(l.currency, l.max_per_payment),
    })),
  )
  const [agents, setAgents] = useState<AgentRow[]>(
    (r?.agent_limits ?? []).map(l => ({
      id: rowId++,
      agent: l.agent,
      currency: l.currency,
      max: show(l.currency, l.max_per_payment),
      daily: show(l.currency, l.daily_max),
    })),
  )
  const [agentsWait, setAgentsWait] = useState(r?.agents_need_approval ?? false)
  const [verifiedOnly, setVerifiedOnly] = useState(r?.verified_wallets_only ?? false)
  const [rows, setRows] = useState<Row[]>(
    policy ? toRows(policy.rules.limits) : [{ id: rowId++, currency: 'USDC', approve: '100.00', deny: '1000.00', daily: '2000.00' }],
  )
  const snapshot = (x: unknown) => JSON.stringify(x, (k, v) => (k === 'id' ? undefined : v))
  const [initial] = useState(() => snapshot([allowlist, paused, cps, agents, agentsWait, verifiedOnly, rows]))
  const dirty = !policy || snapshot([allowlist, paused, cps, agents, agentsWait, verifiedOnly, rows]) !== initial
  const save = useAction(async () => {
    const rules = {
      ...toRules(allowlist, rows, paused),
      ...special(cps, agents),
      agents_need_approval: agentsWait,
      verified_wallets_only: verifiedOnly,
    }
    const { policy: saved } = await setPolicy(call, policy?.version ?? 0, rules)
    toast.ok(`Saved as version ${saved.version}`, 'The enclave applies it from the next payment.')
    onSaved(saved)
  })
  const edit = (id: number, patch: Partial<Row>) => setRows(rs => rs.map(x => (x.id === id ? { ...x, ...patch } : x)))
  const editCp = (id: number, patch: Partial<CpRow>) => setCps(rs => rs.map(x => (x.id === id ? { ...x, ...patch } : x)))
  const editAgent = (id: number, patch: Partial<AgentRow>) => setAgents(rs => rs.map(x => (x.id === id ? { ...x, ...patch } : x)))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void save.start()
  }
  return (
    <form onSubmit={submit} className="grid">
      <Section
        id="who"
        title="Who can be paid"
        description="Only these names, accounts and wallets. Everyone else is refused before any limit is looked at."
        aside={<p className="mt-1 text-xs text-muted-foreground tabular-nums">{allowlist.length} on the list</p>}
      >
        <div className="grid gap-5">
          <div className="grid gap-1.5">
            <label htmlFor="allowlist" className="text-sm font-medium">
              Allowlist
            </label>
            <ChipInput
              id="allowlist"
              mono
              value={allowlist}
              onChange={setAllowlist}
              disabled={preview}
              placeholder="Type a name or 0x address and press Enter. Pasting a list adds every line."
            />
            <p className="text-xs text-muted-foreground">
              Exactly as it appears in payment requests. Payroll, invoices and payment links pay a wallet, so list the 0x address; the names
              in a payroll stay in your browser and are not checked.
            </p>
          </div>
          <div className="border-t pt-5">
            <Toggle
              id="verified-only"
              label="Only wallets their holder proved"
              hint="A payee proves its wallet under Identity by signing with it. Names and unproven addresses are refused."
              checked={verifiedOnly}
              onChange={setVerifiedOnly}
              disabled={preview}
            />
          </div>
        </div>
      </Section>

      <Section
        id="limits"
        title="How much"
        description="Per currency. Above the first amount you are asked; above the second it is refused. A currency not listed is refused."
      >
        <RowTable columns={LIMIT_COLS}>
          {rows.map(x => (
            <div
              key={x.id}
              className="grid items-center gap-2 animate-in fade-in-0 slide-in-from-top-1 max-sm:grid-cols-2!"
              style={rowGrid(LIMIT_COLS)}
            >
              <input
                aria-label="Currency"
                className={cn(cell, 'font-mono uppercase')}
                required
                pattern="[A-Z0-9]{2,10}"
                readOnly={preview}
                value={x.currency}
                placeholder="USDC"
                onChange={e => edit(x.id, { currency: e.target.value.toUpperCase() })}
              />
              {COLUMNS.map(([key, title]) => (
                <input
                  key={key}
                  aria-label={`${title}, ${x.currency}`}
                  className={cn(cell, 'tabular-nums')}
                  required
                  inputMode="decimal"
                  readOnly={preview}
                  value={x[key]}
                  placeholder="0.00"
                  onChange={e => edit(x.id, { [key]: e.target.value })}
                />
              ))}
              <Remove
                what={x.currency || 'this currency'}
                disabled={preview}
                onClick={() => setRows(rs => rs.filter(y => y.id !== x.id))}
              />
            </div>
          ))}
        </RowTable>
        <Add
          disabled={preview || rows.length >= 20}
          onClick={() => setRows(rs => [...rs, { id: rowId++, currency: '', approve: '', deny: '', daily: '' }])}
        >
          Add a currency
        </Add>
      </Section>

      <Section id="counterparty" title="Per counterparty" description="A tighter cap for one payee. The limits above still apply.">
        {cps.length ? (
          <RowTable columns={CP_COLS}>
            {cps.map(x => (
              <div key={x.id} className="grid items-center gap-2 animate-in fade-in-0 slide-in-from-top-1" style={rowGrid(CP_COLS)}>
                <input
                  aria-label="Counterparty"
                  className={cn(cell, 'font-mono text-xs')}
                  readOnly={preview}
                  value={x.counterparty}
                  placeholder="cloud-hosting or 0x…"
                  onChange={e => editCp(x.id, { counterparty: e.target.value })}
                />
                <input
                  aria-label="Currency"
                  className={cn(cell, 'font-mono uppercase')}
                  readOnly={preview}
                  value={x.currency}
                  placeholder="USDC"
                  onChange={e => editCp(x.id, { currency: e.target.value.toUpperCase() })}
                />
                <input
                  aria-label="Most per payment"
                  className={cn(cell, 'tabular-nums')}
                  inputMode="decimal"
                  readOnly={preview}
                  value={x.max}
                  placeholder="500.00"
                  onChange={e => editCp(x.id, { max: e.target.value })}
                />
                <Remove
                  what={x.counterparty || 'this limit'}
                  disabled={preview}
                  onClick={() => setCps(rs => rs.filter(y => y.id !== x.id))}
                />
              </div>
            ))}
          </RowTable>
        ) : (
          <p className="text-sm text-muted-foreground">No payee has its own cap.</p>
        )}
        <Add
          disabled={preview || cps.length >= 100}
          onClick={() => setCps(rs => [...rs, { id: rowId++, counterparty: '', currency: rows[0]?.currency ?? 'USDC', max: '' }])}
        >
          Add a payee cap
        </Add>
      </Section>

      <Section id="agents" title="Per agent" description="What an agent you allowed may ask for. These do not bind you.">
        <div className="grid gap-5">
          <div>
            {agents.length ? (
              <RowTable columns={AGENT_COLS}>
                {agents.map(x => (
                  <div key={x.id} className="grid items-center gap-2 animate-in fade-in-0 slide-in-from-top-1" style={rowGrid(AGENT_COLS)}>
                    <input
                      aria-label="Agent DID"
                      className={cn(cell, 'font-mono text-xs')}
                      readOnly={preview}
                      value={x.agent}
                      placeholder="did:t3n:…"
                      onChange={e => editAgent(x.id, { agent: e.target.value })}
                    />
                    <input
                      aria-label="Currency"
                      className={cn(cell, 'font-mono uppercase')}
                      readOnly={preview}
                      value={x.currency}
                      placeholder="USDC"
                      onChange={e => editAgent(x.id, { currency: e.target.value.toUpperCase() })}
                    />
                    <input
                      aria-label="Per payment"
                      className={cn(cell, 'tabular-nums')}
                      inputMode="decimal"
                      readOnly={preview}
                      value={x.max}
                      placeholder="50.00"
                      onChange={e => editAgent(x.id, { max: e.target.value })}
                    />
                    <input
                      aria-label="Per day"
                      className={cn(cell, 'tabular-nums')}
                      inputMode="decimal"
                      readOnly={preview}
                      value={x.daily}
                      placeholder="200.00"
                      onChange={e => editAgent(x.id, { daily: e.target.value })}
                    />
                    <Remove what="this agent limit" disabled={preview} onClick={() => setAgents(rs => rs.filter(y => y.id !== x.id))} />
                  </div>
                ))}
              </RowTable>
            ) : (
              <p className="text-sm text-muted-foreground">Agents are held only by the limits above.</p>
            )}
            <Add
              disabled={preview || agents.length >= 50}
              onClick={() =>
                setAgents(rs => [...rs, { id: rowId++, agent: '', currency: rows[0]?.currency ?? 'USDC', max: '', daily: '' }])
              }
            >
              Add an agent limit
            </Add>
          </div>
          <div className="border-t pt-5">
            <Toggle
              id="agents-wait"
              label="Ask me about every agent request"
              hint="Even a small one waits on the Payments page until you approve it."
              checked={agentsWait}
              onChange={setAgentsWait}
              disabled={preview}
            />
          </div>
        </div>
      </Section>

      <Section id="pause" title="Emergency stop" description="For a leaked key or a payment you do not recognise." tone="danger">
        <Toggle
          id="paused"
          tone="danger"
          label="Pause all payments"
          hint="Refuses every payment at once, including those you try to approve, until you turn it off and save."
          checked={paused}
          onChange={setPaused}
          disabled={preview}
        />
      </Section>

      {save.error && (
        <Banner tone="bad" role="alert" className="mb-4">
          {save.error}
        </Banner>
      )}
      <SaveBar
        dirty={dirty || save.pending}
        pending={save.pending}
        disabled={preview}
        label={`Save as version ${(policy?.version ?? 0) + 1}`}
        note={policy ? 'Unsaved changes' : 'No policy saved yet'}
        onDiscard={onDiscard}
      />
    </form>
  )
}

export default function PolicyPage() {
  const { call } = useSession()
  const { data, error, set } = useLoad(useCallback(() => getPolicy(call), [call]))
  const [nonce, setNonce] = useState(0)
  const policy = data?.policy
  const r = policy?.rules
  return (
    <>
      <PageHeader label="Protect" title="Payment rules">
        The enclave checks every payment against these rules. Each save is a new version; older ones are kept, so a past decision can still
        be explained.
      </PageHeader>
      {error && <Banner tone="bad">{error}</Banner>}
      {data && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border bg-card px-5 py-3 text-sm animate-in fade-in-0">
          <span className="inline-flex items-center gap-2 font-medium">
            <span
              className={cn('size-2 rounded-full', !policy ? 'bg-muted-foreground' : r?.paused ? 'bg-bad-foreground' : 'bg-ok-foreground')}
            />
            {!policy ? 'No rules yet: every payment is refused' : r?.paused ? 'Paused: every payment is refused' : 'Active'}
          </span>
          {policy && (
            <>
              <span className="text-muted-foreground">
                Version <span className="text-foreground tabular-nums">{policy.version}</span>
              </span>
              <span className="text-muted-foreground">
                <span className="text-foreground tabular-nums">{r?.allowlist.length ?? 0}</span> payees
              </span>
              <span className="text-muted-foreground">
                <span className="text-foreground">{Object.keys(r?.limits ?? {}).join(', ') || 'no currency'}</span>
              </span>
              <span className="text-muted-foreground sm:ml-auto">Saved {formatTime(policy.updated_at)} UTC</span>
            </>
          )}
        </div>
      )}
      {data ? (
        <Editor
          key={`${policy?.version ?? 0}-${nonce}`}
          policy={policy ?? null}
          onSaved={saved => set({ ...data, policy: saved })}
          onDiscard={() => setNonce(n => n + 1)}
        />
      ) : (
        !error && <p className="text-sm text-muted-foreground">Loading…</p>
      )}
    </>
  )
}
