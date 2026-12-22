/**
 * ops-guard (scope A): the enclave decides on proposed payments. It never moves funds: pay only on a receipt whose
 * decision is `allowed` or `approved`, and pay each `request_id` once.
 */
import type { Page } from '@thrue/t3n/audit'
import type { Call } from '@thrue/t3n/call'

/** Whole minor units (cents) per currency. */
export type Limit = { approve_above: number; deny_above: number; daily_max: number }
/** A tighter cap for one counterparty in one currency. */
export type CounterpartyLimit = { counterparty: string; currency: string; max_per_payment: number }
/** What one agent may ask for in one currency. */
export type AgentLimit = { agent: string; currency: string; max_per_payment: number; daily_max: number }
export type Rules = {
  paused?: boolean
  allowlist: string[]
  limits: Record<string, Limit>
  counterparty_limits?: CounterpartyLimit[]
  agent_limits?: AgentLimit[]
  /** Every agent request waits for the owner, however small. */
  agents_need_approval?: boolean
  /** Pay only wallets whose holder proved control of them. Names cannot be proven. */
  verified_wallets_only?: boolean
}
export type Policy = { version: number; updated_at: number; rules: Rules }

export type Purpose = 'vendor' | 'invoice' | 'payroll' | 'agent'
export type Line = { counterparty: string; amount_minor: number }

export type PaymentRequest = {
  /** Chosen by the caller and kept: sending it again returns the same decision instead of counting twice. */
  request_id: string
  purpose: Purpose
  /** Invoice number or payroll period; required for those two, and never cleared twice. */
  reference?: string
  currency: string
  /** One line; up to 100 for payroll. */
  lines: Line[]
}

export type Decision = 'allowed' | 'denied' | 'approval_required' | 'approved' | 'rejected' | 'expired'

export type Receipt = PaymentRequest & {
  decision: Decision
  reason: string
  issues: { line: number; reason: string }[]
  total_minor: number
  policy_version: number
  screening_version: string | null
  requested_by: string
  requested_at: number
  expires_at: number | null
  resolved_at: number | null
}

export type Decided = {
  receipt: Receipt
  receipt_sha256: string
  /** The hash is bound to the ledger entry of this call. This is not a signature. */
  anchored: boolean
  audit_ref: string | null
}

export const getPolicy = (call: Call) => call<{ policy: Policy | null }>('policy-get', {})
/** `baseVersion` is the version that was edited, 0 for the first policy. */
export const setPolicy = (call: Call, baseVersion: number, rules: Rules) =>
  call<{ policy: Policy }>('policy-set', { base_version: baseVersion, rules })
export const requestPayment = (call: Call, payment: PaymentRequest) => call<Decided>('guard-action', payment)
export const resolvePayment = (call: Call, requestId: string, approve: boolean) =>
  call<Decided>('resolve-action', { request_id: requestId, approve })
export const listPayments = (call: Call, page: Page = {}) => call<{ decisions: Receipt[]; next_cursor: string | null }>('decisions', page)

export const mayPay = (r: Receipt) => r.decision === 'allowed' || r.decision === 'approved'

/** "12.50" with 2 decimals becomes 1250, without floating point. More decimals than the currency has are refused. */
export function toMinor(amount: string, decimals: number): number {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(amount.trim())
  const fraction = m?.[2] ?? ''
  if (!m || fraction.length > decimals) throw new Error(`Not an amount with at most ${decimals} decimals`)
  const minor = BigInt(m[1]! + fraction.padEnd(decimals, '0'))
  if (minor <= 0n || minor > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('The amount is out of range')
  return Number(minor)
}

const DECIMALS: Record<string, number> = { USDC: 6, USDT: 6, JPY: 0, KRW: 0, VND: 0 }

/** Decimals used for a currency's minor unit; 2 unless listed. */
export const decimalsOf = (currency: string) => DECIMALS[currency] ?? 2

/** 1250 with 2 decimals becomes "12.50". */
export function fromMinor(minor: number, decimals: number): string {
  const digits = String(minor).padStart(decimals + 1, '0')
  return decimals ? `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}` : digits
}

export type Every = 'once' | 'daily' | 'weekly' | 'monthly'

export type ScheduleInput = {
  /** 3 to 40 lowercase letters, digits or dashes; the same id replaces the schedule. */
  id: string
  name: string
  purpose: Exclude<Purpose, 'agent'>
  currency: string
  lines: Line[]
  every: Every
  /** The first due time, unix seconds. */
  start_at: number
  end_at?: number | null
  paused?: boolean
}

export type Schedule = Omit<ScheduleInput, 'start_at'> & {
  day_of_month: number
  next_at: number | null
  end_at: number | null
  paused: boolean
  runs: number
  last_run: { at: number; due_at: number; request_id: string; decision: Decision; reason: string } | null
  created_at: number
  updated_at: number
}

export type Run = { schedule_id: string; due_at: number; request_id: string; decision: Decision; reason: string }

export const setSchedule = (call: Call, schedule: ScheduleInput) => call<{ schedule: Schedule }>('schedule-set', schedule)
export const listSchedules = (call: Call) => call<{ schedules: Schedule[]; now: number }>('schedule-list', {})
export const deleteSchedule = (call: Call, id: string) => call<{ deleted: string }>('schedule-delete', { id })
/** Decides every due run, up to `limit` (at most 10). Pay only the runs that come back allowed. */
export const runDue = (call: Call, limit?: number) => call<{ runs: Run[]; still_due: number }>('run-due', limit ? { limit } : {})

export type PayrollRow = { row: number; counterparty: string; amount: string; amount_minor?: number; error?: string }

/** One field of a CSV row, with quotes as RFC 4180 has them. */
function splitCsv(line: string): string[] {
  const out: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',' || ch === ';' || ch === '\t') {
      out.push(field)
      field = ''
    } else field += ch
  }
  out.push(field)
  return out.map(f => f.trim())
}

/**
 * Reads a payroll file: one `counterparty,amount` per line, an optional header, and comma, semicolon or tab between
 * them. Amounts are in the currency's major unit ("2500.00"). Every row comes back, with its error if it has one, so
 * the preview can show what is wrong before anything is sent.
 */
export function parsePayroll(text: string, currency: string): PayrollRow[] {
  const decimals = decimalsOf(currency)
  const rows: PayrollRow[] = []
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  lines.forEach((raw, i) => {
    if (!raw.trim()) return
    const [counterparty = '', amount = '', ...rest] = splitCsv(raw)
    if (i === 0 && !/\d/.test(amount)) return
    const row: PayrollRow = { row: i + 1, counterparty, amount }
    if (!counterparty || counterparty.length > 128) row.error = 'needs a counterparty of up to 128 characters'
    else if (rest.some(Boolean)) row.error = 'has more than two columns'
    else {
      try {
        row.amount_minor = toMinor(amount.replace(/[\s_]/g, ''), decimals)
      } catch (e) {
        row.error = (e as Error).message
      }
    }
    rows.push(row)
  })
  return rows
}
