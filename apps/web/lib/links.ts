import type { Call } from '@thrue/t3n/call'

export type Link = {
  code: string
  title: string
  memo?: string
  chain: string
  currency: string
  recipient: string
  amount_minor?: number
  min_minor?: number
  max_minor?: number
  expires_at?: number
  created_at: number
  closed_at?: number
  paid_count: number
  paid_minor: number
  invoice?: Invoice
}

export type InvoiceItem = { description: string; quantity: number; unit_minor: number }
export type Invoice = {
  number: string
  issuer: string
  bill_to: string
  items: InvoiceItem[]
  due_at?: number
  notes?: string
}

/** What a payer sees. */
export type PublicLink = Pick<
  Link,
  'code' | 'title' | 'memo' | 'chain' | 'currency' | 'recipient' | 'amount_minor' | 'min_minor' | 'max_minor' | 'expires_at' | 'invoice'
> & {
  token: string
  decimals: number
  explorer: string
  state: 'open' | 'closed' | 'expired' | 'paid'
}

export type LinkPayment = {
  tx: string
  payer: string
  amount_minor: number
  status: 'paid' | 'outside_terms'
  reason?: 'sanctioned_payer' | 'before_link' | 'closed' | 'expired' | 'wrong_amount' | 'already_paid'
  at: number
  recorded_at: number
  screening_version?: string
}

export type PayResult = { status: 'ok'; payment: LinkPayment; explorer: string; audit_ref: string } | { status: 'failed'; code: string }

export type NewLink = {
  title: string
  memo?: string
  recipient: string
  code?: string
  amount_minor?: number
  min_minor?: number
  max_minor?: number
  expires_at?: number
  invoice?: Invoice
}

export const createLink = (call: Call, input: NewLink) => call<{ link: Link }>('link-create', input)
/** The list with a link just made at the top: a list read straight after the write can come back without it. */
export const withMade = (links: Link[], made: Link | null) => (made && !links.some(l => l.code === made.code) ? [made, ...links] : links)

export const listLinks = (call: Call) => call<{ links: Link[]; now: number }>('link-list', {})
export const closeLink = (call: Call, code: string) => call<{ link: Link }>('link-close', { code })
export const linkPayments = (call: Call, code: string, cursor?: string) =>
  call<{ payments: LinkPayment[]; next_cursor: string | null }>('link-payments', { code, ...(cursor ? { cursor } : {}) })

export const REASONS: Record<NonNullable<LinkPayment['reason']>, string> = {
  sanctioned_payer: 'The payer is on the sanctions list',
  before_link: 'Sent before the link existed',
  closed: 'Sent after the link was closed',
  expired: 'Sent after the link expired',
  wrong_amount: 'The amount does not match the link',
  already_paid: 'The invoice was already paid',
}

/** The invoice's total, as the enclave computes it. */
export const totalOf = (items: readonly InvoiceItem[]) => items.reduce((n, i) => n + i.quantity * i.unit_minor, 0)

/** What the owner sees: an invoice is paid, overdue or void; a link open, closed or expired. */
export function stateOf(l: Link, now: number): 'open' | 'paid' | 'overdue' | 'closed' | 'expired' {
  if (l.invoice && l.paid_count > 0) return 'paid'
  if (l.closed_at) return 'closed'
  if (l.expires_at && l.expires_at <= now) return 'expired'
  if (l.invoice?.due_at && l.invoice.due_at <= now) return 'overdue'
  return 'open'
}

export const day = (t: number) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/** "12.50" → 1250. Null when it is not an amount. */
export function parseAmount(text: string): number | null {
  const m = /^\s*(\d{1,13})(?:[.,](\d{1,2}))?\s*$/.exec(text)
  if (!m) return null
  const minor = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  return minor > 0 ? minor : null
}

export const money = (minor: number, currency: string) =>
  `${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`

export function amountText(l: Pick<Link, 'amount_minor' | 'min_minor' | 'max_minor' | 'currency'>) {
  if (l.amount_minor) return money(l.amount_minor, l.currency)
  if (l.min_minor && l.max_minor) return `${money(l.min_minor, '')}– ${money(l.max_minor, l.currency)}`.replace(' –', '–')
  if (l.max_minor) return `Up to ${money(l.max_minor, l.currency)}`
  if (l.min_minor) return `From ${money(l.min_minor, l.currency)}`
  return `Any amount in ${l.currency}`
}

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
