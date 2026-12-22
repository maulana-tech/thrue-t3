import type { Schedule } from '@thrue/ops-guard'

/** Every time on the schedule pages is UTC, as the enclave keeps it. */
export const DAY = 86_400

export type Occurrence = { schedule: Schedule; at: number; next: boolean; state: 'due' | 'upcoming' | 'paused' | 'done' }

const monthDays = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()

/** The run after `at`, as the contract computes it. */
export function after(s: Pick<Schedule, 'every' | 'day_of_month'>, at: number): number | null {
  if (s.every === 'once') return null
  if (s.every === 'daily') return at + DAY
  if (s.every === 'weekly') return at + 7 * DAY
  const d = new Date(at * 1000)
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth() + 1
  const day = Math.min(s.day_of_month || d.getUTCDate(), monthDays(y, m))
  return Date.UTC(y, m, day, d.getUTCHours(), d.getUTCMinutes()) / 1000
}

/** Runs in [from, to): the last one that ran, the next one, and the ones after it. */
export function occurrences(list: readonly Schedule[], from: number, to: number, now: number): Occurrence[] {
  const out: Occurrence[] = []
  for (const s of list) {
    if (s.last_run && s.last_run.due_at >= from && s.last_run.due_at < to)
      out.push({ schedule: s, at: s.last_run.due_at, next: false, state: 'done' })
    let at = s.next_at
    let first = true
    for (let n = 0; at !== null && at < to && n < 400; n++) {
      if (s.end_at && at > s.end_at) break
      if (at >= from) out.push({ schedule: s, at, next: first, state: s.paused ? 'paused' : first && at <= now ? 'due' : 'upcoming' })
      first = false
      at = after(s, at)
    }
  }
  return out.sort((a, b) => a.at - b.at)
}

export const startOfDay = (t: number) => t - (((t % DAY) + DAY) % DAY)
export const startOfWeek = (t: number) => startOfDay(t) - new Date(t * 1000).getUTCDay() * DAY
export function startOfMonth(t: number) {
  const d = new Date(t * 1000)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000
}
export function addMonths(t: number, n: number) {
  const d = new Date(t * 1000)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1) / 1000
}
export const fmt = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t * 1000).toLocaleString('en-GB', { timeZone: 'UTC', ...o })
export const hhmm = (t: number) => fmt(t, { hour: '2-digit', minute: '2-digit', hour12: false })
