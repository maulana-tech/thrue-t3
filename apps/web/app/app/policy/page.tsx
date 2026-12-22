'use client'
import { decimalsOf, fromMinor, getPolicy, type Policy, type Rules, setPolicy, toMinor } from '@thrue/ops-guard'
import { PlusIcon, SaveIcon, Trash2Icon } from 'lucide-react'
import { type FormEvent, useCallback, useState } from 'react'
import { Field, Submit, TextArea, TextInput, useAction, useLoad } from '@/components/form'
import { Banner, Card, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Button } from '@/components/ui/button'
import { formatTime } from '@/lib/text'

type Row = { id: number; currency: string; approve: string; deny: string; daily: string }
const COLUMNS = [
  ['approve', 'Ask me above'],
  ['deny', 'Refuse above'],
  ['daily', 'Most per day'],
] as const

let rowId = 0
const toRows = (limits: Rules['limits']): Row[] =>
  Object.entries(limits).map(([currency, l]) => {
    const show = (n: number) => fromMinor(n, decimalsOf(currency))
    return { id: rowId++, currency, approve: show(l.approve_above), deny: show(l.deny_above), daily: show(l.daily_max) }
  })

const show = (currency: string, n: number) => fromMinor(n, decimalsOf(currency))
// zero is a valid threshold: "always ask me" or "never"
const amountOf = (s: string, currency: string) => (/^0+(\.0+)?$/.test(s.trim()) ? 0 : toMinor(s, decimalsOf(currency)))

const counterpartyText = (r: Rules | undefined) =>
  (r?.counterparty_limits ?? []).map(l => `${l.counterparty}, ${l.currency}, ${show(l.currency, l.max_per_payment)}`).join('\n')
const agentText = (r: Rules | undefined) =>
  (r?.agent_limits ?? [])
    .map(l => `${l.agent}, ${l.currency}, ${show(l.currency, l.max_per_payment)}, ${show(l.currency, l.daily_max)}`)
    .join('\n')

/** Comma-separated lines; `width` fields each. The line number is in every error. */
function lines(text: string, width: number, what: string): string[][] {
  return text
    .split('\n')
    .map((l, i) => [l.trim(), i + 1] as const)
    .filter(([l]) => l)
    .map(([l, n]) => {
      const fields = l.split(',').map(f => f.trim())
      if (fields.length !== width || fields.some(f => !f)) throw new Error(`${what}, line ${n}: write ${width} values separated by commas`)
      return fields
    })
}

function special(counterparties: string, agents: string): Pick<Rules, 'counterparty_limits' | 'agent_limits'> {
  const money = (s: string, currency: string, what: string) => {
    try {
      return amountOf(s, currency)
    } catch {
      throw new Error(`${what}: ${s} is not an amount in ${currency}`)
    }
  }
  return {
    counterparty_limits: lines(counterparties, 3, 'Per counterparty').map(([counterparty, c, max]) => {
      const currency = c!.toUpperCase()
      return { counterparty: counterparty!, currency, max_per_payment: money(max!, currency, 'Per counterparty') }
    }),
    agent_limits: lines(agents, 4, 'Per agent').map(([agent, c, max, daily]) => {
      const currency = c!.toUpperCase()
      if (!/^did:t3n:[0-9a-fA-F]{40}$/.test(agent!)) throw new Error(`Per agent: ${agent} is not a did:t3n: address`)
      return {
        agent: agent!.toLowerCase(),
        currency,
        max_per_payment: money(max!, currency, 'Per agent'),
        daily_max: money(daily!, currency, 'Per agent'),
      }
    }),
  }
}

function toRules(allowlist: string, rows: Row[], paused: boolean): Rules {
  const limits: Rules['limits'] = {}
  for (const r of rows) {
    if (limits[r.currency]) throw new Error(`${r.currency} is listed twice`)
    const amount = (s: string) => amountOf(s, r.currency)
    try {
      limits[r.currency] = { approve_above: amount(r.approve), deny_above: amount(r.deny), daily_max: amount(r.daily) }
    } catch {
      throw new Error(`${r.currency}: write amounts like 1000.00, with at most ${decimalsOf(r.currency)} decimals`)
    }
  }
  return {
    paused,
    allowlist: allowlist
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean),
    limits,
  }
}

function Editor({ policy, onSaved }: { policy: Policy | null; onSaved: () => Promise<void> }) {
  const { call, preview } = useSession()
  const [allowlist, setAllowlist] = useState(policy?.rules.allowlist.join('\n') ?? '')
  const [paused, setPaused] = useState(policy?.rules.paused ?? false)
  const [counterparties, setCounterparties] = useState(counterpartyText(policy?.rules))
  const [agents, setAgents] = useState(agentText(policy?.rules))
  const [agentsWait, setAgentsWait] = useState(policy?.rules.agents_need_approval ?? false)
  const [verifiedOnly, setVerifiedOnly] = useState(policy?.rules.verified_wallets_only ?? false)
  const [rows, setRows] = useState<Row[]>(
    policy ? toRows(policy.rules.limits) : [{ id: rowId++, currency: 'USD', approve: '100.00', deny: '1000.00', daily: '2000.00' }],
  )
  const save = useAction(async () => {
    const rules = {
      ...toRules(allowlist, rows, paused),
      ...special(counterparties, agents),
      agents_need_approval: agentsWait,
      verified_wallets_only: verifiedOnly,
    }
    await setPolicy(call, policy?.version ?? 0, rules)
    await onSaved()
  })
  const edit = (id: number, patch: Partial<Row>) => setRows(rs => rs.map(r => (r.id === id ? { ...r, ...patch } : r)))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void save.start()
  }
  return (
    <form onSubmit={submit} className="grid gap-6">
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card title="Who can be paid" description="Everyone else is refused.">
          <Field label="Allowlist" htmlFor="allowlist" hint="One name, account or address per line, exactly as it appears in requests.">
            <TextArea
              id="allowlist"
              rows={9}
              readOnly={preview}
              className="font-mono text-xs"
              value={allowlist}
              onChange={e => setAllowlist(e.target.value)}
            />
          </Field>
          <label className="mt-4 flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-primary"
              disabled={preview}
              checked={verifiedOnly}
              onChange={e => setVerifiedOnly(e.target.checked)}
            />
            <span>
              Only wallets their holder proved
              <span className="block text-xs text-muted-foreground">
                A payee proves its wallet under Identity by signing with it. Names and unproven addresses are refused.
              </span>
            </span>
          </label>
        </Card>
        <Card title="How much" description="A currency that is not listed is refused.">
          <div className="grid gap-5">
            {rows.map(r => (
              <div key={r.id} className="grid grid-cols-2 items-end gap-3 border-b pb-5 sm:grid-cols-[5rem_1fr_1fr_1fr_auto]">
                <Field label="Currency" htmlFor={`currency-${r.id}`}>
                  <TextInput
                    id={`currency-${r.id}`}
                    required
                    pattern="[A-Z0-9]{2,10}"
                    readOnly={preview}
                    value={r.currency}
                    onChange={e => edit(r.id, { currency: e.target.value.toUpperCase() })}
                  />
                </Field>
                {COLUMNS.map(([key, title]) => (
                  <Field key={key} label={title} htmlFor={`${key}-${r.id}`}>
                    <TextInput
                      id={`${key}-${r.id}`}
                      required
                      inputMode="decimal"
                      readOnly={preview}
                      value={r[key]}
                      onChange={e => edit(r.id, { [key]: e.target.value })}
                    />
                  </Field>
                ))}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${r.currency}`}
                  disabled={preview}
                  onClick={() => setRows(rs => rs.filter(x => x.id !== r.id))}
                >
                  <Trash2Icon />
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              size="sm"
              className="justify-self-start"
              disabled={preview || rows.length >= 20}
              onClick={() => setRows(rs => [...rs, { id: rowId++, currency: '', approve: '', deny: '', daily: '' }])}
            >
              <PlusIcon /> Add a currency
            </Button>
          </div>
        </Card>
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card title="Per counterparty" description="A tighter cap for one counterparty. The general limits still apply.">
          <Field label="Limits" htmlFor="counterparty-limits" hint="One per line: counterparty, currency, most per payment.">
            <TextArea
              id="counterparty-limits"
              rows={5}
              readOnly={preview}
              placeholder="0xVendor, USD, 500.00"
              className="font-mono text-xs"
              value={counterparties}
              onChange={e => setCounterparties(e.target.value)}
            />
          </Field>
        </Card>
        <Card title="Per agent" description="What an agent you allowed may ask for. You are not bound by these.">
          <div className="grid gap-4">
            <Field label="Limits" htmlFor="agent-limits" hint="One per line: agent DID, currency, most per payment, most per day.">
              <TextArea
                id="agent-limits"
                rows={4}
                readOnly={preview}
                placeholder="did:t3n:…, USD, 50.00, 200.00"
                className="font-mono text-xs"
                value={agents}
                onChange={e => setAgents(e.target.value)}
              />
            </Field>
            <label className="flex w-fit items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                disabled={preview}
                checked={agentsWait}
                onChange={e => setAgentsWait(e.target.checked)}
              />
              Ask me about every agent request
            </label>
          </div>
        </Card>
      </div>
      <Card title="Pause" description="Refuses every payment at once, including those you try to approve.">
        <label className="flex w-fit items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            disabled={preview}
            checked={paused}
            onChange={e => setPaused(e.target.checked)}
          />
          Pause all payments
        </label>
      </Card>
      {save.error && (
        <Banner tone="bad" role="alert">
          {save.error}
        </Banner>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <Submit pending={save.pending} disabled={preview} icon={<SaveIcon />}>
          Save as version {(policy?.version ?? 0) + 1}
        </Submit>
        {policy && (
          <p className="text-xs text-muted-foreground">
            Version {policy.version}, saved {formatTime(policy.updated_at)} UTC
          </p>
        )}
      </div>
    </form>
  )
}

export default function PolicyPage() {
  const { call } = useSession()
  const { data, error, reload } = useLoad(useCallback(() => getPolicy(call), [call]))
  return (
    <>
      <PageHeader label="ops-guard" title="Your payment policy">
        The enclave applies these rules. Older versions are kept, so past decisions can still be explained.
      </PageHeader>
      {error && <Banner tone="bad">{error}</Banner>}
      {data && !data.policy && <Banner tone="info">You have no policy yet, so every payment is refused.</Banner>}
      {data ? (
        <Editor key={data.policy?.version ?? 0} policy={data.policy} onSaved={reload} />
      ) : (
        !error && <p className="text-sm text-muted-foreground">Loading…</p>
      )}
    </>
  )
}
