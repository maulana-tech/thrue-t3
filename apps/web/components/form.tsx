'use client'
import { CheckIcon, LoaderIcon } from 'lucide-react'
import { type ComponentProps, type ReactNode, useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { errorText } from '@/lib/text'
import { cn } from '@/lib/utils'

export const field =
  'w-full rounded-md border bg-background px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring read-only:text-muted-foreground disabled:text-muted-foreground'

export function Field({ label, hint, htmlFor, children }: { label: string; hint?: ReactNode; htmlFor: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  )
}

export const TextInput = ({ className, ...p }: ComponentProps<'input'>) => <input className={cn(field, 'h-9', className)} {...p} />
export const TextArea = ({ className, ...p }: ComponentProps<'textarea'>) => (
  <textarea className={cn(field, 'resize-y py-2 leading-relaxed', className)} {...p} />
)

export function Options<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string
  value: T
  options: { value: T; title: string; body: string }[]
  onChange: (v: T) => void
  disabled?: boolean
}) {
  return (
    <fieldset className="grid gap-1.5" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className={cn('grid gap-2', options.length % 2 === 0 ? 'grid-cols-2' : 'sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]')}>
        {options.map(o => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'relative flex flex-col rounded-lg border p-3 text-left transition-[border-color,background-color,box-shadow] duration-150 disabled:opacity-60',
              value === o.value ? 'border-primary bg-info/30 ring-1 ring-primary' : 'hover:border-ring hover:bg-muted/40',
            )}
          >
            <span className="block pr-5 text-sm font-medium">{o.title}</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{o.body}</span>
            <span
              className={cn(
                'absolute top-3 right-3 grid size-4 place-items-center rounded-full border transition-colors',
                value === o.value && 'border-primary bg-primary text-primary-foreground',
              )}
            >
              {value === o.value && <CheckIcon className="size-2.5 animate-in zoom-in-50" />}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/** A submit button that spins while it works and pops a check for a moment once it worked. */
export function Submit({
  pending,
  done,
  icon,
  children,
  ...p
}: ComponentProps<typeof Button> & { pending: boolean; done?: boolean; icon: ReactNode }) {
  return (
    <Button type="submit" {...p} disabled={pending || p.disabled} aria-busy={pending}>
      {pending ? (
        <LoaderIcon className="animate-spin" />
      ) : done ? (
        <CheckIcon key="done" className="animate-in zoom-in-50 spin-in-12 duration-300" />
      ) : (
        icon
      )}
      {children}
    </Button>
  )
}

/** One action with its pending state, result and readable error. */
export function useAction<A extends unknown[], T>(run: (...args: A) => Promise<T>) {
  const [state, setState] = useState<{ pending: boolean; data?: T; error?: string; done?: boolean }>({ pending: false })
  const start = async (...args: A) => {
    setState({ pending: true })
    try {
      const data = await run(...args)
      // `done` is true for a moment, long enough to show a check
      setState({ pending: false, data, done: true })
      setTimeout(() => setState(s => (s.data === data ? { ...s, done: false } : s)), 1800)
      return data
    } catch (e) {
      setState({ pending: false, error: errorText(e) })
    }
  }
  return { ...state, start }
}

/** Loads once, and again through `reload`. */
export function useLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data?: T; error?: string }>({})
  const reload = useCallback(async () => {
    try {
      setState({ data: await load() })
    } catch (e) {
      setState({ error: errorText(e) })
    }
  }, [load])
  useEffect(() => {
    void reload()
  }, [reload])
  // what a write just returned: a read straight after a write can still come back with the old value
  const set = useCallback((data: T) => setState({ data }), [])
  return { ...state, reload, set }
}
