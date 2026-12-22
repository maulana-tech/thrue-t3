import type { Call } from '@thrue/t3n/call'
import { isAddress } from '@/lib/wallet'

export type Payout = { line: number; tx: string; from: string; amount_minor: number; at: number; recorded_at: number }
export type PayoutResult = { status: 'ok'; payout: Payout; explorer: string; audit_ref: string } | { status: 'failed'; code: string }

export const confirmPayout = (call: Call, requestId: string, line: number, tx: string) =>
  call<PayoutResult>('payout-confirm', { request_id: requestId, line, tx })
export const listPayouts = (call: Call, requestId: string) =>
  call<{ payouts: Payout[]; lines: number; paid_minor: number; total_minor: number }>('payouts', { request_id: requestId })

export type Person = { row: number; name: string; wallet: string; amount: string; amount_minor?: number; error?: string }

function cells(line: string): string[] {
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

/** "2,500.00" or "2500,5" to cents. */
export function centsOf(text: string): number | null {
  let t = text.replace(/[\s_]/g, '').replace(/^(usdc|\$)/i, '')
  // a comma followed by one or two digits at the end is a decimal comma
  if (/,\d{1,2}$/.test(t) && !t.includes('.')) t = t.replace(',', '.')
  t = t.replace(/,/g, '')
  const m = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(t)
  if (!m) return null
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  return cents > 0 ? cents : null
}

/**
 * A payroll file: `name, wallet, amount` per line, an optional header, and comma, semicolon or tab between the fields.
 * Every row comes back with its error, so the table shows what is wrong before anything is sent.
 */
export function parsePeople(text: string): Person[] {
  const people: Person[] = []
  const seen = new Map<string, number>()
  text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .forEach((raw, i) => {
      if (!raw.trim()) return
      const [name = '', wallet = '', amount = '', ...rest] = cells(raw)
      if (i === 0 && !isAddress(wallet) && !/\d/.test(amount)) return
      const p: Person = { row: i + 1, name, wallet: wallet.toLowerCase(), amount }
      const cents = centsOf(amount)
      if (!name) p.error = 'No name'
      else if (!isAddress(wallet)) p.error = 'Not a 0x wallet address'
      else if (rest.some(Boolean))
        p.error = /^\d+$/.test(rest[0] ?? '') ? 'Use a dot for cents, or put the amount in quotes: "1000,50"' : 'More than three columns'
      else if (cents === null) p.error = 'Not an amount'
      else if (seen.has(p.wallet)) p.error = `Same wallet as row ${seen.get(p.wallet)}`
      else p.amount_minor = cents
      if (isAddress(wallet) && !seen.has(p.wallet)) seen.set(p.wallet, p.row)
      people.push(p)
    })
  return people
}

/** Names stay in this browser: the enclave decides on wallets and amounts only. */
const namesSlot = (did: string, requestId: string) => `tt-payroll-names:${did}:${requestId}`
export const saveNames = (did: string, requestId: string, names: string[]) =>
  localStorage.setItem(namesSlot(did, requestId), JSON.stringify(names))
export function loadNames(did: string, requestId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(namesSlot(did, requestId)) ?? '[]')
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}

export const SAMPLE_CSV = `name, wallet, amount
Ana Putri, 0x1111111111111111111111111111111111111111, 2500.00
Budi Santoso, 0x2222222222222222222222222222222222222222, 1800.00
Citra Dewi, 0x3333333333333333333333333333333333333333, 2100.50`

/** One person as typed into the payroll form. */
export type Draft = { id: number; name: string; wallet: string; amount: string }
export type DraftErrors = { name?: string; wallet?: string; amount?: string }

/** What is wrong with each row, by field; an empty row is skipped, not an error. */
export function checkDrafts(rows: readonly Draft[]): { errors: Map<number, DraftErrors>; filled: Draft[] } {
  const errors = new Map<number, DraftErrors>()
  const seen = new Map<string, number>()
  const filled = rows.filter(r => r.name.trim() || r.wallet.trim() || r.amount.trim())
  filled.forEach((r, i) => {
    const e: DraftErrors = {}
    const wallet = r.wallet.trim().toLowerCase()
    if (!r.name.trim()) e.name = 'Add a name'
    if (!wallet) e.wallet = 'Add the wallet'
    else if (!isAddress(wallet)) e.wallet = 'A wallet is 0x and 40 characters'
    else if (seen.has(wallet)) e.wallet = `Same wallet as person ${(seen.get(wallet) ?? 0) + 1}`
    else seen.set(wallet, i)
    if (!r.amount.trim()) e.amount = 'Add the amount'
    else if (centsOf(r.amount) === null) e.amount = 'Such as 2500 or 2500.50'
    if (e.name || e.wallet || e.amount) errors.set(r.id, e)
  })
  return { errors, filled }
}

/** The people of the last run, so next month starts from them. Kept in this browser only. */
const teamSlot = (did: string) => `tt-payroll-team:${did}`
export const saveTeam = (did: string, rows: readonly Omit<Draft, 'id'>[]) => localStorage.setItem(teamSlot(did), JSON.stringify(rows))
export function loadTeam(did: string): Omit<Draft, 'id'>[] {
  try {
    const v = JSON.parse(localStorage.getItem(teamSlot(did)) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
