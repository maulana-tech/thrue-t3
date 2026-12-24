'use client'
import { BotIcon, SnowflakeIcon } from 'lucide-react'
import { Mark } from '@/components/pieces'
import type { CompanyCard, Spend } from '@/lib/cards'
import { money } from '@/lib/links'
import { cn } from '@/lib/utils'

const usd = (minor: number) => money(minor, 'USDC')
// contours that start off the card, so only their curves are in frame
const RINGS = Array.from({ length: 12 }, (_, i) => 70 + i * 34)

/** The card's own id, grouped like a card number. It is the enclave's id, not a payment card number. */
const idLine = (id: string) => {
  const tail = id
    .replace(/^card-/, '')
    .slice(-4)
    .toUpperCase()
  return `•••• •••• •••• ${tail}`
}

export const usedShare = (c: CompanyCard) => (c.budget_minor ? Math.min(1, (c.spent_minor + c.held_minor) / c.budget_minor) : 0)

/** The face of a company card: chip, id, holder, what is left. Frozen and closed cards are drawn grey. */
export function CardFace({ card, className, tucked = false }: { card: CompanyCard; className?: string; tucked?: boolean }) {
  const live = card.status === 'active'
  return (
    <div
      role="img"
      aria-label={`${card.name} card, ${usd(card.remaining_minor)} left of ${usd(card.budget_minor)}${live ? '' : `, ${card.status}`}`}
      className={cn(
        'relative aspect-[1.586] w-full overflow-hidden rounded-[18px] text-white shadow-[0_18px_40px_-18px_rgb(6_71_179/0.55)] ring-1 ring-black/10 select-none',
        live
          ? 'bg-[linear-gradient(135deg,#0b56d6_0%,#0647b3_42%,#03215c_100%)]'
          : 'bg-[linear-gradient(135deg,#6b7280_0%,#4b5563_46%,#1f2937_100%)] shadow-none',
        className,
      )}
    >
      <svg aria-hidden="true" viewBox="0 0 640 404" className="absolute inset-0 h-full w-full">
        {RINGS.map((r, i) => (
          <circle key={r} cx="660" cy="-30" r={r} fill="none" stroke="currentColor" strokeOpacity={0.16 - i * 0.009} strokeWidth="1.5" />
        ))}
      </svg>
      <span className="absolute inset-0 bg-[radial-gradient(circle_at_18%_100%,rgb(110_231_255/0.22),transparent_45%)]" />

      {/* chip */}
      <span className="absolute top-[14%] left-[7%] h-[17%] w-[12%] overflow-hidden rounded-[18%] border border-black/25 bg-[linear-gradient(135deg,#f5f1e6_0%,#c2bcae_45%,#e9e4d8_100%)]">
        <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-black/25" />
        <span className="absolute inset-x-0 top-1/3 h-px bg-black/25" />
        <span className="absolute inset-x-0 bottom-1/3 h-px bg-black/25" />
        <span className="absolute top-1/2 left-0 h-[34%] w-[28%] -translate-y-1/2 rounded-r-[35%] border border-l-0 border-black/25" />
        <span className="absolute top-1/2 right-0 h-[34%] w-[28%] -translate-y-1/2 rounded-l-[35%] border border-r-0 border-black/25" />
      </span>

      <span className="absolute top-[12%] right-[6%] flex items-center gap-2">
        {card.agent && (
          <span
            className="grid size-6 place-items-center rounded-full bg-white/15 ring-1 ring-white/20"
            title={`Agent card: ${card.agent}`}
          >
            <BotIcon className="size-3.5" />
          </span>
        )}
        {card.status === 'frozen' && (
          <span className="flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-medium tracking-wider uppercase">
            <SnowflakeIcon className="size-3" /> Frozen
          </span>
        )}
        {card.status === 'closed' && (
          <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-medium tracking-wider uppercase">Closed</span>
        )}
        <Mark className="h-[18px] text-white" />
      </span>

      <span className="absolute top-[40%] left-[7%] font-mono text-[13px] tracking-[0.14em] whitespace-nowrap text-white/80">
        {idLine(card.id)}
      </span>

      <span className={cn('absolute right-[6%] bottom-[30%] text-right transition-opacity duration-300', tucked && 'opacity-0')}>
        <span className="block text-[8px] font-medium tracking-[0.18em] text-white/50 uppercase">Left to spend</span>
        <span className="block text-xl leading-tight font-medium tabular-nums">{usd(card.remaining_minor)}</span>
      </span>

      <span className="absolute bottom-[8%] left-[7%] flex items-end gap-6">
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-[8px] font-medium tracking-[0.18em] text-white/50 uppercase">Card</span>
          <span className="max-w-[11rem] truncate text-[12px] font-medium tracking-[0.05em] uppercase">{card.name}</span>
        </span>
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-[8px] font-medium tracking-[0.18em] text-white/50 uppercase">Held by</span>
          <span className="max-w-[9rem] truncate text-[12px] font-medium tracking-[0.05em] uppercase">
            {card.holder ?? (card.agent ? 'Agent' : 'Company')}
          </span>
        </span>
      </span>
      <span className="absolute right-[6%] bottom-[8%] font-mono text-[12px] font-semibold tracking-[0.12em] text-white/90">USDC</span>
    </div>
  )
}

/** One card in the list: a small face with the last four, what is left, and how much of the budget is used. */
export function CardRow({ card, selected, onSelect }: { card: CompanyCard; selected: boolean; onSelect: () => void }) {
  const share = usedShare(card)
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        'flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors',
        selected ? 'bg-accent ring-1 ring-primary/40' : 'hover:bg-muted/60',
        card.status === 'closed' && 'opacity-60',
      )}
    >
      <span
        className={cn(
          'grid h-9 w-14 shrink-0 place-items-center rounded-md font-mono text-[10px] font-semibold tracking-wider text-white',
          card.status === 'active' ? 'bg-[linear-gradient(135deg,#0b56d6,#03215c)]' : 'bg-slate-500',
        )}
      >
        {card.id.slice(-4).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-3">
          <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-medium">
            {card.name}
            {card.agent && <BotIcon className="size-3.5 shrink-0 text-muted-foreground" />}
          </span>
          {card.status === 'active' ? (
            <span className="shrink-0 text-xs font-medium tabular-nums">{usd(card.remaining_minor)} left</span>
          ) : (
            <span className="shrink-0 rounded bg-warn px-1.5 py-0.5 text-[10px] font-medium text-warn-foreground capitalize">
              {card.status}
            </span>
          )}
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
          {usd(card.spent_minor + card.held_minor)} of {usd(card.budget_minor)} used
        </span>
        <span className="mt-2 block h-1 overflow-hidden rounded-full bg-border">
          <span className="block h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${share * 100}%` }} />
        </span>
      </span>
    </button>
  )
}

const DAY = 86_400
const weekday = (t: number) => new Date(t * 1000).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })

/** Where a card's money went in the last seven days: a bar a day, then the merchants it paid. Held and paid spends count. */
export function CardSpending({ spends, now }: { spends: Spend[]; now: number }) {
  const today = Math.floor(now / DAY)
  const counted = spends.filter(s => s.status === 'settled' || s.status === 'authorized' || s.status === 'pending_approval')
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = today - 6 + i
    const total = counted.filter(s => Math.floor(s.requested_at / DAY) === d).reduce((n, s) => n + s.amount_minor, 0)
    return { d, total }
  })
  const peak = Math.max(0, ...days.map(x => x.total))
  const week = counted.filter(s => s.requested_at >= (today - 6) * DAY)
  const byMerchant = new Map<string, { name: string; total: number; count: number }>()
  for (const s of week) {
    const m = byMerchant.get(s.merchant) ?? {
      name: s.merchant_name ?? `${s.merchant.slice(0, 6)}…${s.merchant.slice(-4)}`,
      total: 0,
      count: 0,
    }
    m.total += s.amount_minor
    m.count++
    byMerchant.set(s.merchant, m)
  }
  if (!week.length) return <p className="text-sm text-muted-foreground">No spends on this card in the last seven days.</p>
  return (
    <div className="grid gap-4">
      <div
        className="flex h-24 items-end gap-2"
        role="img"
        aria-label={`Spent by day: ${days.map(x => `${weekday(x.d * DAY)} ${usd(x.total)}`).join(', ')}`}
      >
        {days.map(x => (
          <div
            key={x.d}
            className="flex h-full flex-1 flex-col items-center justify-end gap-1"
            title={`${weekday(x.d * DAY)}: ${usd(x.total)}`}
          >
            <div
              className={cn('w-full rounded-[4px] transition-[height] duration-500', x.total ? 'bg-primary' : 'bg-border')}
              style={{ height: x.total && peak ? `${Math.max(6, (x.total / peak) * 100)}%` : '2px' }}
            />
            <span className="text-[10.5px] text-muted-foreground">{weekday(x.d * DAY)}</span>
          </div>
        ))}
      </div>
      <ul className="divide-y border-t">
        {[...byMerchant.values()]
          .sort((a, b) => b.total - a.total)
          .map(m => (
            <li key={m.name} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="min-w-0 truncate font-medium">
                {m.name}
                <span className="ml-2 font-normal text-muted-foreground">
                  {m.count} {m.count === 1 ? 'spend' : 'spends'}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{usd(m.total)}</span>
            </li>
          ))}
      </ul>
    </div>
  )
}
