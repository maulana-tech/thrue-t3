'use client'
import { EyeIcon, EyeOffIcon } from 'lucide-react'
import { useState } from 'react'
import type { CompanyCard } from '@/lib/cards'
import { money } from '@/lib/links'
import { cn } from '@/lib/utils'
import { CardFace } from './card-face'

const usd = (minor: number) => money(minor, 'USDC')

/**
 * A card tucked into a sleeve. Pressing the sleeve lifts the card out and folds the sleeve's front down, so the whole
 * face shows; the eye on the sleeve shows the card's full id and its agent. Only CSS transitions, and none at all for
 * someone who asked for less motion.
 */
export function CardFolder({ card, className }: { card: CompanyCard; className?: string }) {
  const [open, setOpen] = useState(false)
  const [details, setDetails] = useState(false)
  const tail = card.id.slice(-4).toUpperCase()
  return (
    <div
      data-open={open}
      className={cn('group/folder relative aspect-[1029/640] w-full max-w-[24rem] select-none [perspective:1200px]', className)}
    >
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-label={`${open ? 'Put away' : 'Take out'} ${card.name}, card ending in ${tail}`}
        className="absolute inset-0 block rounded-2xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background active:scale-[0.98] motion-safe:transition-transform"
      >
        {/* the sleeve's back */}
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-[12%] bottom-0 origin-bottom rounded-2xl border bg-card motion-safe:transition-[transform,opacity] motion-safe:duration-300 group-data-[open=true]/folder:translate-y-[18%] group-data-[open=true]/folder:scale-y-[0.18] group-data-[open=true]/folder:opacity-0"
        />
        <span
          aria-hidden="true"
          className="absolute top-0 right-[4.5%] left-[4.5%] z-10 origin-bottom will-change-transform motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-[cubic-bezier(0.34,1.4,0.64,1)] group-data-[open=true]/folder:-translate-y-[6%] group-data-[open=true]/folder:scale-[1.02]"
        >
          <CardFace card={card} tucked={!open} />
        </span>
      </button>

      {/* the sleeve's front: folds down when the card comes out */}
      <div
        inert={open}
        aria-hidden={open}
        className="pointer-events-none absolute inset-x-0 top-[46%] bottom-0 z-20 origin-bottom [backface-visibility:hidden] motion-safe:transition-[transform,opacity] motion-safe:duration-300 group-data-[open=true]/folder:translate-y-[18%] group-data-[open=true]/folder:opacity-0 group-data-[open=true]/folder:[transform:rotateX(-72deg)]"
      >
        <svg aria-hidden="true" viewBox="0 0 384 120" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
          <path
            d="M0 16C0 7 6 2 15 2H128C148 2 158 30 192 30C226 30 236 2 256 2H369C378 2 384 7 384 16V104C384 113 378 118 369 118H15C6 118 0 113 0 104Z"
            className="fill-card stroke-foreground/15"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d="M10 20C10 13 14 10 21 10H126C143 10 154 38 192 38C230 38 241 10 258 10H363C370 10 374 13 374 20V100C374 106 370 110 363 110H21C14 110 10 106 10 100Z"
            fill="none"
            className="stroke-foreground/20"
            strokeDasharray="5 5"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="absolute inset-x-[6%] inset-y-0 flex flex-col justify-between py-[5%]">
          <div className="flex items-start justify-between">
            <button
              type="button"
              tabIndex={open ? -1 : undefined}
              onClick={() => setDetails(d => !d)}
              aria-pressed={details}
              aria-label={details ? 'Hide card details' : 'Show card details'}
              className="pointer-events-auto grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {details ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
            </button>
            <div className="flex gap-4 pt-1.5 text-right">
              <span className="grid gap-0.5">
                <span className="text-[9px] font-medium tracking-[0.12em] text-muted-foreground/70 uppercase">Left</span>
                <span className="text-xs font-medium tabular-nums">{usd(card.remaining_minor)}</span>
              </span>
              <span className="grid gap-0.5">
                <span className="text-[9px] font-medium tracking-[0.12em] text-muted-foreground/70 uppercase">Budget</span>
                <span className="text-xs font-medium tabular-nums">{usd(card.budget_minor)}</span>
              </span>
            </div>
          </div>
          <div className="grid gap-1">
            <div className="flex min-w-0 items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-lg leading-tight font-medium">{card.name}</span>
              <span
                key={String(details)}
                className="shrink-0 font-mono text-[11px] tracking-[0.04em] animate-in fade-in-0 slide-in-from-bottom-1 duration-200"
              >
                {details ? card.id : <span className="text-muted-foreground">•••• {tail}</span>}
              </span>
            </div>
            {details && (
              <span className="truncate font-mono text-[10px] text-muted-foreground animate-in fade-in-0 duration-200">
                {card.agent ? `Agent ${card.agent}` : (card.holder ?? 'Held by the company')}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
