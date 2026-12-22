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
}

/** What a payer sees. */
export type PublicLink = Pick<
  Link,
  'code' | 'title' | 'memo' | 'chain' | 'currency' | 'recipient' | 'amount_minor' | 'min_minor' | 'max_minor' | 'expires_at'
> & {
  token: string
  decimals: number
  explorer: string
  state: 'open' | 'closed' | 'expired'
}

export type LinkPayment = {
  tx: string
  payer: string
  amount_minor: number
  status: 'paid' | 'outside_terms'
  reason?: 'sanctioned_payer' | 'before_link' | 'closed' | 'expired' | 'wrong_amount'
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
}

export const createLink = (call: Call, input: NewLink) => call<{ link: Link }>('link-create', input)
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
}

export const BASE_SEPOLIA = {
  chainId: '0x14a34',
  chainName: 'Base Sepolia',
  rpcUrls: ['https://sepolia.base.org'],
  blockExplorerUrls: ['https://sepolia.basescan.org'],
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
}

/** The ERC-20 `transfer(to, amount)` call. `units` is in the token's smallest unit. */
export function transferData(to: string, units: bigint): string {
  const word = (hex: string) => hex.padStart(64, '0')
  return `0xa9059cbb${word(to.slice(2).toLowerCase())}${word(units.toString(16))}`
}

/** amount_minor (two decimals) to the token's smallest unit. */
export const toUnits = (minor: number, decimals: number) => BigInt(minor) * 10n ** BigInt(decimals - 2)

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
