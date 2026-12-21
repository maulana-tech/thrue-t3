/**
 * ops-guard (scope A): the enclave decides on proposed payments. It never moves funds: pay only on a receipt whose
 * decision is `allowed` or `approved`, and pay each `request_id` once.
 */
import type { Page } from '@thrue/t3n/audit'
import type { Call } from '@thrue/t3n/call'

/** Whole minor units (cents) per currency. */
export type Limit = { approve_above: number; deny_above: number; daily_max: number }
export type Rules = { paused?: boolean; allowlist: string[]; limits: Record<string, Limit> }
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
