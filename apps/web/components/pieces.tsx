// Pieces on top of the ui primitives, taken from ELISE: page header, cards, tiles, callouts, links and the brand mark.
import { AlertTriangleIcon, ArrowUpRightIcon, CheckCircle2Icon, InfoIcon, XCircleIcon } from 'lucide-react'
import Link from 'next/link'
import type { ComponentProps, ReactNode } from 'react'
import { CardAction, CardContent, CardDescription, CardHeader, CardTitle, Card as UICard } from '@/components/ui/card'
import { cn } from '@/lib/utils'

/** Mono eyebrow with a square (or round) bullet. */
export function MonoLabel({ children, className, round = false }: { children: ReactNode; className?: string; round?: boolean }) {
  return (
    <p className={cn('flex items-center gap-2 font-mono text-[11px] tracking-wider uppercase', className)}>
      <span className={cn('size-1.5 shrink-0 bg-current', round && 'rounded-full')} aria-hidden />
      {children}
    </p>
  )
}

export function PageHeader({
  title,
  label,
  children,
  actions,
}: {
  title: ReactNode
  label?: ReactNode
  children?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl min-w-0">
        {label && (
          <MonoLabel round className="mb-3 text-primary">
            {label}
          </MonoLabel>
        )}
        <h1 className="text-3xl leading-tight font-normal tracking-tight break-words md:text-4xl">{title}</h1>
        {children && <p className="mt-2 text-sm text-muted-foreground">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Card with title, description and actions. `flush` lets tables run edge to edge, padded at the card edge. */
export function Card({
  title,
  description,
  actions,
  children,
  className,
  contentClassName,
  flush = false,
  ...props
}: Omit<ComponentProps<'section'>, 'title'> & {
  title?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  contentClassName?: string
  flush?: boolean
}) {
  return (
    <UICard className={cn(flush && 'gap-0 pb-0', className)} {...props}>
      {(title || actions) && (
        <CardHeader className={cn(flush && 'border-b')}>
          {title && <CardTitle>{title}</CardTitle>}
          {description && <CardDescription>{description}</CardDescription>}
          {actions && <CardAction>{actions}</CardAction>}
        </CardHeader>
      )}
      <CardContent
        className={cn(
          flush &&
            'px-0 [&_td:first-child]:pl-(--card-spacing) [&_td:last-child]:pr-(--card-spacing) [&_th:first-child]:pl-(--card-spacing) [&_th:last-child]:pr-(--card-spacing)',
          contentClassName,
        )}
      >
        {children}
      </CardContent>
    </UICard>
  )
}

/** Number tile: label and icon on top, value, one-line hint. Same height in a row; optionally a link. */
export function Stat({
  label,
  value,
  hint,
  icon,
  href,
  ...props
}: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; href?: string } & Omit<ComponentProps<'section'>, 'title'>) {
  const body = (
    <UICard
      className={cn(
        'h-full gap-3 max-sm:[--card-spacing:--spacing(4)]',
        href && 'transition-colors hover:bg-accent/40 hover:ring-primary/40',
      )}
      {...props}
    >
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <CardDescription className="font-mono text-[10px] tracking-wider uppercase sm:text-[11px]">{label}</CardDescription>
        {icon && (
          <span className="hidden size-8 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground sm:grid [&_svg]:size-4">
            {icon}
          </span>
        )}
      </CardHeader>
      <CardContent className="mt-auto">
        <div className="text-2xl leading-none font-normal tabular-nums sm:text-3xl">{value}</div>
        {hint && <div className="mt-2 text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </UICard>
  )
  return href ? (
    <Link href={href} className="block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
      {body}
    </Link>
  ) : (
    body
  )
}

const BANNER_TONE = {
  ok: 'bg-ok text-ok-foreground',
  bad: 'bg-bad text-bad-foreground',
  warn: 'bg-warn text-warn-foreground',
  info: 'bg-info text-info-foreground',
  muted: 'border bg-card text-foreground',
}
const BANNER_ICON = { ok: CheckCircle2Icon, bad: XCircleIcon, warn: AlertTriangleIcon, info: InfoIcon, muted: InfoIcon }

/** Inline callout for a state that needs attention on the page itself. */
export function Banner({
  tone,
  icon,
  children,
  className,
  ...props
}: { tone: keyof typeof BANNER_TONE; icon?: ReactNode; children: ReactNode; className?: string } & ComponentProps<'div'>) {
  const Icon = BANNER_ICON[tone]
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-lg px-4 py-3 text-sm animate-in fade-in-0 slide-in-from-top-1 duration-300 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0',
        BANNER_TONE[tone],
        className,
      )}
      {...props}
    >
      {icon ?? <Icon />}
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  )
}

export function Hash({ value, head = 8, tail = 6 }: { value?: string | null; head?: number; tail?: number }) {
  if (!value) return <span className="text-muted-foreground/60">-</span>
  return (
    <code className="font-mono text-xs whitespace-nowrap text-muted-foreground" title={value}>
      {value.length > head + tail + 3 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value}
    </code>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="grid place-items-center gap-1 rounded-lg border border-dashed px-6 py-10 text-center">
      <p className="text-sm font-medium">{title}</p>
      {children && <p className="max-w-md text-sm text-muted-foreground">{children}</p>}
    </div>
  )
}

/** The mark: a T whose left arm is blacked out by a cyan bar. Colour follows the text; size through `className`. */
export function Mark({ className = 'h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={cn('w-auto', className)} fill="currentColor" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="8" width="12" height="5" />
      <rect width="7" height="5" fill="var(--color-cyan)" />
      <rect x="8" y="6" width="5" height="14" />
    </svg>
  )
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <Mark />
      <span className="font-mono text-[15px] tracking-[0.2em] whitespace-nowrap">THRUE-TERM</span>
    </span>
  )
}

const ARROW_TONE = {
  light: ['bg-white text-cobalt', 'bg-cobalt text-white'],
  solid: ['bg-cobalt text-white', 'bg-white text-cobalt'],
  dark: ['bg-ink text-white', 'bg-white text-ink'],
} as const

/** Primary call to action: a flat block with the arrow in its own square. A plain anchor for links off the portal. */
export function ArrowLink({
  tone = 'light',
  className,
  children,
  href,
  external = false,
  ...props
}: Omit<ComponentProps<'a'>, 'href'> & { href: string; tone?: keyof typeof ARROW_TONE; external?: boolean }) {
  const [shell, box] = ARROW_TONE[tone]
  const cls = cn(
    'group inline-flex h-11 items-center justify-between gap-8 rounded-[4px] py-1 pr-1 pl-4 text-[15px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan',
    shell,
    className,
  )
  const inner = (
    <>
      {children}
      <span
        className={cn(
          'grid size-9 place-items-center rounded-[3px] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5',
          box,
        )}
      >
        <ArrowUpRightIcon className="size-4" />
      </span>
    </>
  )
  return external ? (
    <a href={href} className={cls} {...props}>
      {inner}
    </a>
  ) : (
    <Link href={href} className={cls} {...props}>
      {inner}
    </Link>
  )
}

/** Deterministic pixel pattern: the chance of `to` grows row by row, with rare cyan accents. */
function pixelCells(cols: number, rows: number, seed: number) {
  let x = seed
  const rand = () => {
    x = (x * 1103515245 + 12345) % 2147483648
    return x / 2147483648
  }
  const out: { c: number; r: number; fill: 'to' | 'cyan' }[] = []
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const v = rand()
      if (v < (r + 1) / (rows + 1)) out.push({ c, r, fill: 'to' })
      else if (v > 0.965) out.push({ c, r, fill: 'cyan' })
    }
  return out
}

/** Blocky band between sections: the `from` colour on top dissolving into `to`. */
export function PixelBand({
  from = 'var(--cobalt)',
  to = 'var(--ink)',
  cols = 24,
  rows = 5,
  seed = 7,
}: {
  from?: string
  to?: string
  cols?: number
  rows?: number
  seed?: number
}) {
  return (
    <svg
      data-pixels
      viewBox={`0 0 ${cols} ${rows}`}
      className="block w-full"
      style={{ background: from }}
      aria-hidden
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
    >
      {pixelCells(cols, rows, seed).map(({ c, r, fill }) => (
        <rect data-cell key={`${r}-${c}`} x={c} y={r} width="1.01" height="1.01" fill={fill === 'to' ? to : 'var(--color-cyan)'} />
      ))}
      <rect x="0" y={rows - 0.01} width={cols} height="0.02" fill={to} />
    </svg>
  )
}
