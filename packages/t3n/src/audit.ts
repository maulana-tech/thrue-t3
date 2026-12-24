import type { Call } from './call.ts'

export type Count = { type: string; count: number }

export type AuditEntry = {
  audit_ref: string
  action:
    | 'safe_llm_call'
    | 'safe_chat'
    | 'scan'
    | 'guard_action'
    | 'resolve_action'
    | 'link_payment'
    | 'payout'
    | 'id_proof'
    | 'schedule_set'
    | 'schedule_delete'
    | 'card_program'
    | 'card_set'
    | 'card_spend'
    | 'card_resolve'
    | 'card_settle'
    | 'card_deposit'
    | 'card_withdrawal'
  at: number
  outcome: string
  agent?: string
  preset?: string
  provider?: string
  model?: string
  model_tokens?: number
  policy_version?: number
  /** On a payment decision: vendor, invoice, payroll or agent. */
  purpose?: string
  counts: Count[]
  rules_version: string
}

export type Page = { cursor?: string; limit?: number }

export const history = (call: Call, page: Page = {}) => call<{ entries: AuditEntry[]; next_cursor: string | null }>('history', page)

export type UsageEvent = { at: number; user: string; action: string; outcome: string; counts: Count[] }

export type UsageSnapshot = {
  generated_at: string
  calls: number
  users: number
  by_action: Record<string, number>
  by_outcome: Record<string, number>
  redactions: Record<string, number>
  findings: Record<string, number>
  by_day: { day: string; calls: number; users: number }[]
}

/** Public totals: no user hash and no single event is in the result. */
export function summarise(events: readonly UsageEvent[], now = new Date()): UsageSnapshot {
  const add = (to: Record<string, number>, key: string, n = 1) => {
    to[key] = (to[key] ?? 0) + n
  }
  const total: Pick<UsageSnapshot, 'by_action' | 'by_outcome' | 'redactions' | 'findings'> = {
    by_action: {},
    by_outcome: {},
    redactions: {},
    findings: {},
  }
  const days = new Map<string, { calls: number; users: Set<string> }>()
  for (const e of events) {
    add(total.by_action, e.action)
    add(total.by_outcome, e.outcome)
    for (const c of e.counts) add(e.action === 'scan' ? total.findings : total.redactions, c.type, c.count)
    const day = new Date(e.at * 1000).toISOString().slice(0, 10)
    const d = days.get(day) ?? { calls: 0, users: new Set() }
    d.calls++
    d.users.add(e.user)
    days.set(day, d)
  }
  return {
    generated_at: now.toISOString(),
    calls: events.length,
    users: new Set(events.map(e => e.user)).size,
    ...total,
    by_day: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, d]) => ({ day, calls: d.calls, users: d.users.size })),
  }
}

/** Every usage event, for the operator. */
export async function allEvents(call: Call): Promise<UsageEvent[]> {
  const events: UsageEvent[] = []
  let cursor: string | null = null
  do {
    const page: { events: UsageEvent[]; next_cursor: string | null } = await call('stats', { limit: 500, ...(cursor ? { cursor } : {}) })
    events.push(...page.events)
    cursor = page.next_cursor
  } while (cursor)
  return events
}
