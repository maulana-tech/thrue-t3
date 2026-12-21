'use client'
import { useState } from 'react'
import { label } from '@/lib/text'

type Day = { day: string; calls: number; users: number }

const short = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** Every day between the first and the last, so a quiet day shows as a gap and not as a shorter axis. */
export function fillDays(days: Day[]): Day[] {
  const first = days[0]
  const last = days.at(-1)
  if (!first || !last) return []
  const known = new Map(days.map(d => [d.day, d]))
  const out: Day[] = []
  for (let t = Date.parse(first.day); t <= Date.parse(last.day); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10)
    out.push(known.get(day) ?? { day, calls: 0, users: 0 })
  }
  return out
}

export function CallsPerDay({ days }: { days: Day[] }) {
  const [active, setActive] = useState<number | null>(null)
  const all = fillDays(days).slice(-60)
  const max = Math.max(...all.map(d => d.calls), 1)
  const shown = active === null ? undefined : all[active]
  return (
    <div>
      <p className="h-5 text-sm text-muted-foreground" aria-live="polite">
        {shown ? (
          <>
            <span className="text-foreground">{short(shown.day)}</span>: {shown.calls} calls by {shown.users} accounts
          </>
        ) : (
          `Busiest day: ${max} calls`
        )}
      </p>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: only clears the reading above; each bar is a button */}
      <div className="mt-4 flex h-44 items-end gap-0.5 border-b" onMouseLeave={() => setActive(null)}>
        {all.map((d, i) => (
          <button
            key={d.day}
            type="button"
            aria-label={`${short(d.day)}: ${d.calls} calls by ${d.users} accounts`}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
            className="group flex h-full min-w-0 flex-1 items-end justify-center outline-none"
          >
            <span
              className="w-full max-w-6 rounded-t-[4px] bg-primary group-hover:opacity-75 group-focus-visible:ring-2 group-focus-visible:ring-ring"
              style={{ height: d.calls ? `max(3px, ${(d.calls / max) * 100}%)` : 0 }}
            />
          </button>
        ))}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[11px] text-muted-foreground">
        <span>{all[0] && short(all[0].day)}</span>
        {all.length > 1 && <span>{short(all.at(-1)!.day)}</span>}
      </div>
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer text-muted-foreground">Show as a table</summary>
        <table className="mt-3 w-full max-w-sm text-left tabular-nums">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 font-normal">Day (UTC)</th>
              <th className="py-1 text-right font-normal">Calls</th>
              <th className="py-1 text-right font-normal">Accounts</th>
            </tr>
          </thead>
          <tbody>
            {all.map(d => (
              <tr key={d.day} className="border-t">
                <td className="py-1">{short(d.day)}</td>
                <td className="py-1 text-right">{d.calls}</td>
                <td className="py-1 text-right">{d.users}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}

/** Counts by kind, largest first. Every bar carries its name and number, so colour says nothing on its own. */
export function Breakdown({ counts, empty }: { counts: Record<string, number>; empty: string }) {
  const rows = Object.entries(counts).sort(([, a], [, b]) => b - a)
  const max = rows[0]?.[1] ?? 1
  if (!rows.length) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <ul className="grid gap-3">
      {rows.map(([name, n]) => (
        <li key={name} className="text-sm">
          <span className="flex justify-between gap-4">
            <span>{label(name)}</span>
            <span className="tabular-nums">{n.toLocaleString('en-GB')}</span>
          </span>
          <span className="mt-1 block h-2 rounded-r-[4px] bg-primary" style={{ width: `max(3px, ${(n / max) * 100}%)` }} />
        </li>
      ))}
    </ul>
  )
}
