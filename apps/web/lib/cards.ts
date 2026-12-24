// Card Pay: company cards kept as spend controls in the enclave, paid from a card account on Base Sepolia.
import type { Call } from '@thrue/t3n/call'

export type Program = {
  treasury: string
  deposited_minor: number
  withdrawn_minor: number
  allocated_minor: number
  held_minor: number
  spent_minor: number
  balance_minor: number
  unallocated_minor: number
  spendable_minor: number
  created_at: number
  updated_at: number
}

export type CardStatus = 'active' | 'frozen' | 'closed'
export type Limits = { per_spend_max?: number; daily_max?: number; monthly_max?: number; approve_above?: number }
export type Merchant = { address: string; name?: string }

export type CompanyCard = {
  id: string
  name: string
  holder?: string
  agent?: string
  status: CardStatus
  budget_minor: number
  held_minor: number
  spent_minor: number
  remaining_minor: number
  used_today_minor: number
  used_this_month_minor: number
  limits: Limits
  merchants: Merchant[]
  categories: string[]
  created_at: number
  updated_at: number
}

export type SpendStatus = 'pending_approval' | 'authorized' | 'settled' | 'declined' | 'voided'

export type Spend = {
  id: string
  card: string
  merchant: string
  merchant_name?: string
  amount_minor: number
  category: string
  memo?: string
  receipt_doc?: string
  status: SpendStatus
  reason?: string
  agent?: string
  requested_at: number
  resolved_at?: number
  settlement?: { tx: string; from: string; at: number }
  screening_version?: string
}

export type Movement = {
  kind: 'deposit' | 'withdrawal'
  tx: string
  from: string
  to: string
  amount_minor: number
  status: 'counted' | 'outside_terms'
  reason?: string
  at: number
  recorded_at: number
}

export type CardsState = {
  program: Program | null
  cards: CompanyCard[]
  chain: { id: string; token: string; symbol: string; decimals: number; explorer: string }
  categories: string[]
}

export type CardInput = {
  id?: string
  name: string
  holder?: string
  agent?: string
  status?: CardStatus
  budget_minor: number
  limits: Limits
  merchants: Merchant[]
  categories: string[]
}

export type Confirmed =
  | { status: 'ok'; movement?: Movement; spend?: Spend; program: Program; explorer: string; audit_ref: string }
  | { status: 'failed'; code: string }

export const getCards = (call: Call) => call<CardsState>('card-get', {})
export const setProgram = (call: Call, treasury: string) => call<{ program: Program }>('card-program-set', { treasury })
export const setCard = (call: Call, input: CardInput) => call<{ card: CompanyCard; program: Program }>('card-set', input)
export const listSpends = (call: Call, filter: { card?: string; status?: SpendStatus } = {}) =>
  call<{ spends: Spend[]; next_cursor: string | null; movements: Movement[] }>('card-spends', { ...filter, limit: 100 })
export const spend = (
  call: Call,
  input: {
    request_id: string
    card: string
    merchant: string
    merchant_name?: string
    amount_minor: number
    category: string
    memo?: string
  },
) => call<{ spend: Spend; remaining_minor: number; replayed?: boolean }>('card-spend', input)
export const resolveSpend = (
  call: Call,
  input: { spend: string; action: 'approve' | 'decline' | 'void' | 'note'; memo?: string; category?: string; receipt_doc?: string },
) => call<{ spend: Spend }>('card-resolve', input)
export const confirmTransfer = (
  call: Call,
  input: { kind: 'deposit'; tx: string } | { kind: 'withdrawal'; tx: string; to: string } | { kind: 'settle'; tx: string; spend: string },
) => call<Confirmed>('card-confirm', input)

export const CATEGORY: Record<string, string> = {
  software: 'Software',
  cloud: 'Cloud',
  ads: 'Ads',
  travel: 'Travel',
  meals: 'Meals',
  office: 'Office',
  services: 'Services',
  other: 'Other',
}

export const STATUS: Record<SpendStatus, { label: string; tone: 'ok' | 'bad' | 'warn' | 'info' | 'neutral' }> = {
  pending_approval: { label: 'Waits for you', tone: 'warn' },
  authorized: { label: 'Authorized, to pay', tone: 'info' },
  settled: { label: 'Paid', tone: 'ok' },
  declined: { label: 'Declined', tone: 'bad' },
  voided: { label: 'Voided', tone: 'neutral' },
}

/** Why the enclave declined a spend, or did not count a transfer. */
export const REASON: Record<string, string> = {
  card_frozen: 'The card is frozen.',
  card_closed: 'The card is closed.',
  sanctioned_merchant: 'The merchant is on the sanctions list.',
  merchant_not_allowed: 'The card may not pay this merchant.',
  category_not_allowed: 'The card may not be used for this category.',
  over_per_spend: 'Above the card’s limit for one spend.',
  over_daily: 'Above the card’s daily limit.',
  over_monthly: 'Above the card’s monthly limit.',
  over_budget: 'Above what is left of the card’s budget.',
  card_account_short: 'The card account does not hold enough money.',
  declined_by_owner: 'You declined it.',
  from_card_account: 'It came from the card account itself.',
  sanctioned_payer: 'The sender is on the sanctions list.',
  before_card_account: 'It was sent before the card account was set up.',
  not_whole_cents: 'The amount has fractions of a cent.',
  not_from_card_account: 'That transfer did not come from the card account.',
  wrong_amount: 'That transfer is not the spend’s exact amount.',
  before_spend: 'That transfer was sent before the spend was authorized.',
  tx_not_found: 'The chain does not show that transaction yet.',
  tx_failed: 'That transaction failed on chain.',
  no_transfer_to_recipient: 'That transaction sent no USDC to the right address.',
  several_payers: 'That transaction has more than one sender.',
  egress_not_granted: 'The gateway may not read the chain for you yet. Renew the permission on the overview page.',
  chain_unreachable: 'The chain did not answer. Try again in a moment.',
  chain_error: 'The chain gave an answer the gateway could not read. Try again.',
}

export const reasonText = (code?: string) => (code ? (REASON[code] ?? code.replaceAll('_', ' ')) : '')

export const newRequestId = () => `card-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

export const limitText = (l: Limits, money: (n: number) => string) =>
  [
    l.per_spend_max && `${money(l.per_spend_max)} a spend`,
    l.daily_max && `${money(l.daily_max)} a day`,
    l.monthly_max && `${money(l.monthly_max)} a month`,
    l.approve_above && `you approve above ${money(l.approve_above)}`,
  ]
    .filter(Boolean)
    .join(' · ') || 'No limits beyond its budget'

/** Settled spends as a CSV expense report. */
export function expenseCsv(spends: Spend[], cards: CompanyCard[], explorer: string): string {
  const name = new Map(cards.map(c => [c.id, c.name]))
  const cell = (v: string | number | undefined) => {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  const rows = spends
    .filter(s => s.status === 'settled')
    .map(s => [
      new Date((s.settlement?.at ?? s.requested_at) * 1000).toISOString().slice(0, 10),
      name.get(s.card) ?? s.card,
      s.merchant_name ?? '',
      s.merchant,
      CATEGORY[s.category] ?? s.category,
      (s.amount_minor / 100).toFixed(2),
      'USDC',
      s.memo ?? '',
      s.settlement ? `${explorer}${s.settlement.tx}` : '',
    ])
  return [['date', 'card', 'merchant', 'merchant_address', 'category', 'amount', 'currency', 'memo', 'transaction'], ...rows]
    .map(r => r.map(cell).join(','))
    .join('\n')
}
