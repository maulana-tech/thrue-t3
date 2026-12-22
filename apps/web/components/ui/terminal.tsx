'use client'
import { ArrowDownIcon, BanIcon, CheckIcon, CircleCheckIcon, CircleXIcon, CopyIcon, SquareTerminalIcon, WrapTextIcon } from 'lucide-react'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export type Tone = 'default' | 'muted' | 'ok' | 'warn' | 'bad' | 'info' | 'strong'
/** One output line: plain parts, each with its own tone. */
export type TermLine = { id: number; parts: { text: string; tone?: Tone }[] }

const TONE: Record<Tone, string> = {
  default: 'text-foreground',
  strong: 'font-semibold text-foreground',
  muted: 'text-muted-foreground',
  ok: 'text-ok-foreground',
  warn: 'text-warn-foreground',
  bad: 'text-bad-foreground',
  info: 'text-info-foreground',
}

const duration = (ms: number) =>
  ms < 1000
    ? `${Math.max(1, Math.round(ms))} ms`
    : ms < 60_000
      ? `${(ms / 1000).toFixed(1)} s`
      : `${Math.floor(ms / 60_000)} m ${Math.round((ms % 60_000) / 1000)} s`

/** A log of lines that grows, building it up as work proceeds. */
export function useTerminal() {
  const [lines, setLines] = useState<TermLine[]>([])
  const next = useRef(0)
  const write = (...parts: (string | { text: string; tone?: Tone })[]) => {
    const line = { id: next.current++, parts: parts.map(p => (typeof p === 'string' ? { text: p } : p)) }
    setLines(l => [...l.slice(-1999), line])
  }
  return { lines, write, clear: () => setLines([]) }
}

function Tip({ hint, children }: { hint: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}

const iconButton =
  'grid size-7 place-items-center rounded-md text-muted-foreground transition-[background-color,color,scale] duration-150 hover:bg-muted hover:text-foreground active:scale-95 disabled:pointer-events-none disabled:opacity-40 aria-pressed:bg-muted aria-pressed:text-foreground [&_svg]:size-3.5'

/** Process output in a terminal frame: a running spinner, elapsed time, exit badge, follow, wrap, clear and copy. */
export function Terminal({
  lines,
  command,
  title,
  running = false,
  exitCode,
  onClear,
  height = 320,
  className,
  empty = 'No output',
}: {
  lines: TermLine[]
  command?: string
  title?: string
  running?: boolean
  exitCode?: number | null
  onClear?: () => void
  height?: number
  className?: string
  empty?: string
}) {
  const [wrap, setWrap] = useState(true)
  const [follow, setFollow] = useState(true)
  const [copied, setCopied] = useState(false)
  const [started, setStarted] = useState<number | null>(null)
  const [took, setTook] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const ours = useRef(false)

  useEffect(() => {
    if (running) {
      const t = Date.now()
      setStarted(t)
      setTook(null)
      setNow(t)
      const id = window.setInterval(() => setNow(Date.now()), 500)
      return () => window.clearInterval(id)
    }
    setStarted(s => {
      if (s !== null) setTook(Date.now() - s)
      return null
    })
  }, [running])

  useLayoutEffect(() => {
    const el = box.current
    if (el && follow && lines.length >= 0) {
      ours.current = true
      el.scrollTop = el.scrollHeight
    }
  }, [lines, follow])

  const finished = !running && exitCode !== undefined && exitCode !== null
  const failed = finished && exitCode !== 0
  const text = () => lines.map(l => l.parts.map(p => p.text).join('')).join('\n')

  return (
    <div
      data-state={running ? 'running' : failed ? 'failed' : finished ? 'done' : 'idle'}
      className={cn('relative flex flex-col overflow-hidden rounded-xl border bg-muted/40 shadow-xs', className)}
    >
      <div className="flex h-10 shrink-0 items-center gap-2.5 border-b ps-3 pe-1.5">
        <span
          className={cn(
            'grid size-4 place-items-center',
            failed ? 'text-bad-foreground' : running ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          {running ? (
            <svg viewBox="0 0 16 16" fill="none" className="size-3.5 animate-spin" aria-hidden="true">
              <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1.5" />
              <path d="M8 1.75A6.25 6.25 0 0 1 14.25 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          ) : failed ? (
            <CircleXIcon className="size-4" />
          ) : (
            <SquareTerminalIcon className="size-4" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5 text-[13px]">
          {command ? (
            <span className="flex min-w-0 gap-1.5 font-mono">
              <span className="text-muted-foreground select-none">$</span>
              <span className="truncate">{command}</span>
            </span>
          ) : (
            <span className="truncate font-medium">{title ?? 'Terminal'}</span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground tabular-nums">
          {running && started !== null ? (
            <span>{now - started >= 1000 ? duration(now - started) : 'Running'}</span>
          ) : finished ? (
            <>
              {took !== null && <span>{duration(took)}</span>}
              <span
                className={cn(
                  'inline-flex h-5 items-center gap-1 rounded px-1.5 font-mono animate-in zoom-in-90',
                  failed ? 'bg-bad text-foreground' : 'bg-ok text-muted-foreground',
                )}
              >
                {failed ? (
                  <CircleXIcon className="size-3 text-bad-foreground" />
                ) : (
                  <CircleCheckIcon className="size-3 text-ok-foreground" />
                )}
                exit {exitCode}
              </span>
            </>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          <Tip hint={wrap ? 'Scroll long lines' : 'Wrap long lines'}>
            <button type="button" aria-label="Wrap lines" aria-pressed={wrap} className={iconButton} onClick={() => setWrap(w => !w)}>
              <WrapTextIcon />
            </button>
          </Tip>
          <Tip hint={follow ? 'Stop following output' : 'Follow output'}>
            <button
              type="button"
              aria-label="Follow output"
              aria-pressed={follow}
              disabled={!running}
              className={iconButton}
              onClick={() => setFollow(f => !f)}
            >
              <ArrowDownIcon />
            </button>
          </Tip>
          {onClear && (
            <Tip hint="Clear">
              <button type="button" aria-label="Clear output" disabled={!lines.length || running} className={iconButton} onClick={onClear}>
                <BanIcon />
              </button>
            </Tip>
          )}
          <Tip hint={copied ? 'Copied' : 'Copy output'}>
            <button
              type="button"
              aria-label="Copy output"
              disabled={!lines.length}
              className={cn(iconButton, 'relative')}
              onClick={() =>
                navigator.clipboard
                  ?.writeText(text())
                  .then(() => {
                    setCopied(true)
                    window.setTimeout(() => setCopied(false), 1500)
                  })
                  .catch(() => {})
              }
            >
              <CopyIcon
                className={cn(
                  'absolute transition-[opacity,scale,filter] duration-150',
                  copied ? 'scale-75 opacity-0 blur-[2px]' : 'opacity-100',
                )}
              />
              <CheckIcon
                className={cn(
                  'absolute transition-[opacity,scale,filter] duration-150',
                  copied ? 'opacity-100' : 'scale-75 opacity-0 blur-[2px]',
                )}
              />
            </button>
          </Tip>
        </span>
      </div>
      <section
        ref={box}
        aria-label={command ? `Output of ${command}` : (title ?? 'Terminal')}
        aria-live="off"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region is reachable by keyboard
        tabIndex={0}
        onScroll={e => {
          const el = e.currentTarget
          if (ours.current) {
            ours.current = false
            return
          }
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 8
          if (!atBottom && follow && running) setFollow(false)
          else if (atBottom && !follow) setFollow(true)
        }}
        style={{ height }}
        className={cn(
          'min-h-0 overflow-auto px-3 py-2.5 font-mono text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset',
          wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre',
        )}
      >
        {lines.length === 0 ? (
          <div className="font-sans text-muted-foreground">{running ? 'Waiting for output…' : empty}</div>
        ) : (
          lines.map((l, i) => (
            <div key={l.id} className="min-h-5 animate-in fade-in-0 duration-150">
              {l.parts.map((p, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a line never reorder
                <span key={j} className={TONE[p.tone ?? 'default']}>
                  {p.text}
                </span>
              ))}
              {running && i === lines.length - 1 && (
                <span className="ms-1 inline-block size-[0.55em] animate-pulse rounded-[0.12em] bg-foreground align-baseline" />
              )}
            </div>
          ))
        )}
      </section>
      <button
        type="button"
        tabIndex={!follow && running ? 0 : -1}
        aria-hidden={follow || !running}
        onClick={() => setFollow(true)}
        className={cn(
          'absolute end-3 bottom-3 inline-flex h-7 items-center gap-1.5 rounded-md border bg-popover px-2.5 text-xs font-medium shadow-md transition-[opacity,translate] duration-150 active:scale-95 [&_svg]:size-3.5',
          !follow && running ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-1 opacity-0',
        )}
      >
        <ArrowDownIcon /> Latest output
      </button>
    </div>
  )
}
