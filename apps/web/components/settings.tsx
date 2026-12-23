'use client'
import { LoaderIcon, RotateCcwIcon, SaveIcon, XIcon } from 'lucide-react'
import { Switch as S } from 'radix-ui'
import { type ClipboardEvent, type KeyboardEvent, type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * A settings section: what it is on the left, its controls on the right. Sections stack with a rule between them,
 * so a long page reads as one list instead of a grid of cards of different heights.
 */
export function Section({
  id,
  title,
  description,
  children,
  tone,
  aside,
}: {
  id?: string
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  tone?: 'danger'
  aside?: ReactNode
}) {
  return (
    <section
      id={id}
      className="grid scroll-mt-20 gap-4 border-t py-8 first:border-t-0 first:pt-2 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-10"
    >
      <div className="grid content-start gap-1.5">
        <h2 className={cn('text-base font-medium tracking-tight', tone === 'danger' && 'text-bad-foreground')}>{title}</h2>
        {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
        {aside}
      </div>
      <div
        className={cn('min-w-0 rounded-xl border bg-card p-5 shadow-xs sm:p-6', tone === 'danger' && 'border-bad-foreground/25 bg-bad/30')}
      >
        {children}
      </div>
    </section>
  )
}

/** Switch with a label and a line under it, the whole row clickable. */
export function Toggle({
  id,
  label,
  hint,
  checked,
  onChange,
  disabled,
  tone,
}: {
  id: string
  label: ReactNode
  hint?: ReactNode
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  tone?: 'danger'
}) {
  return (
    <div className="flex items-start justify-between gap-6">
      <label htmlFor={id} className={cn('grid gap-0.5', !disabled && 'cursor-pointer')}>
        <span className="text-sm font-medium">{label}</span>
        {hint && <span className="text-xs leading-relaxed text-muted-foreground">{hint}</span>}
      </label>
      <S.Root
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        className={cn(
          'relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent bg-input transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50',
          tone === 'danger' ? 'data-[state=checked]:bg-bad-foreground' : 'data-[state=checked]:bg-primary',
        )}
      >
        <S.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] data-[state=checked]:translate-x-4" />
      </S.Root>
    </div>
  )
}

// Commas, semicolons, tabs and every kind of line break: a list copied from a sheet, a Windows file or a Mac app.
const LIST_BREAK = /[,;\t\r\n\u2028\u2029]/

/** A list of short values as chips: Enter or a comma adds, a pasted list adds every line, Backspace takes the last. */
export function ChipInput({
  id,
  value,
  onChange,
  placeholder,
  disabled,
  max = 500,
  mono,
}: {
  id: string
  value: string[]
  onChange: (v: string[]) => void
  placeholder?: string
  disabled?: boolean
  max?: number
  mono?: boolean
}) {
  const [draft, setDraft] = useState('')
  const add = (text: string) => {
    const next = [...value]
    for (const t of text
      .split(LIST_BREAK)
      .map(s => s.trim())
      .filter(Boolean))
      if (!next.includes(t)) next.push(t)
    onChange(next.slice(0, max))
    setDraft('')
  }
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'Enter' || e.key === ',') && draft.trim()) {
      e.preventDefault()
      add(draft)
    } else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1))
  }
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text')
    if (LIST_BREAK.test(text)) {
      e.preventDefault()
      add(text)
    }
  }
  return (
    <div
      className={cn(
        'flex min-h-24 flex-wrap content-start items-start gap-1.5 rounded-lg border bg-background p-2 transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30',
        disabled && 'opacity-70',
      )}
    >
      {value.map(v => (
        <span
          key={v}
          className={cn(
            'inline-flex max-w-full items-center gap-1 rounded-md bg-muted py-0.5 pr-1 pl-2 text-xs animate-in zoom-in-90 duration-150',
            mono && 'font-mono',
          )}
        >
          <span className="truncate">{v}</span>
          {!disabled && (
            <button
              type="button"
              aria-label={`Remove ${v}`}
              onClick={() => onChange(value.filter(x => x !== v))}
              className="grid size-4 place-items-center rounded text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
            >
              <XIcon className="size-3" />
            </button>
          )}
        </span>
      ))}
      <input
        id={id}
        value={draft}
        disabled={disabled}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={keys}
        onPaste={paste}
        onBlur={() => draft.trim() && add(draft)}
        placeholder={value.length ? '' : placeholder}
        className={cn(
          'h-6 min-w-40 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground',
          mono && 'font-mono text-xs',
        )}
      />
    </div>
  )
}

/** A compact table of editable rows: one header, inputs without their own labels, a remove button per row. */
export function RowTable({
  columns,
  children,
  empty,
}: {
  columns: { label: string; className?: string }[]
  children: ReactNode
  empty?: ReactNode
}) {
  const grid = columns.map(c => c.className ?? '1fr').join(' ')
  return (
    <div className="grid gap-1.5">
      <div
        className="hidden gap-2 px-0.5 text-xs font-medium text-muted-foreground sm:grid"
        style={{ gridTemplateColumns: `${grid} 2rem` }}
      >
        {columns.map(c => (
          <span key={c.label}>{c.label}</span>
        ))}
        <span />
      </div>
      {children}
      {empty}
    </div>
  )
}

export const rowGrid = (columns: { className?: string }[]) => ({
  gridTemplateColumns: `${columns.map(c => c.className ?? '1fr').join(' ')} 2rem`,
})

export const cell =
  'h-9 w-full min-w-0 rounded-md border bg-background px-2.5 text-sm outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 read-only:text-muted-foreground aria-invalid:border-bad-foreground'

/** Floats at the bottom of the page while there are unsaved changes. */
export function SaveBar({
  dirty,
  pending,
  label,
  note,
  onDiscard,
  disabled,
}: {
  dirty: boolean
  pending: boolean
  label: string
  note?: ReactNode
  onDiscard: () => void
  disabled?: boolean
}) {
  return (
    <div
      aria-hidden={!dirty}
      className={cn(
        'pointer-events-none sticky bottom-4 z-30 flex justify-center transition-[opacity,translate] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]',
        dirty ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0',
      )}
    >
      <div className={cn('flex items-center gap-3 rounded-xl border bg-popover py-2 pr-2 pl-4 shadow-xl', dirty && 'pointer-events-auto')}>
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-warn-foreground opacity-50" />
          <span className="relative inline-flex size-2 rounded-full bg-warn-foreground" />
        </span>
        <span className="text-sm">{note ?? 'Unsaved changes'}</span>
        <Button type="button" variant="ghost" size="sm" tabIndex={dirty ? 0 : -1} onClick={onDiscard} disabled={pending}>
          <RotateCcwIcon /> Discard
        </Button>
        <Button type="submit" size="sm" tabIndex={dirty ? 0 : -1} disabled={pending || disabled}>
          {pending ? <LoaderIcon className="animate-spin" /> : <SaveIcon />} {label}
        </Button>
      </div>
    </div>
  )
}
