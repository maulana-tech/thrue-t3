'use client'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { Select } from 'radix-ui'
import { cn } from '@/lib/utils'

export type ChoiceOption<T extends string> = { value: T; label: string; hint?: string }

/** A dropdown that opens with a small pop and marks the current choice. Radix keeps it keyboard and screen-reader friendly. */
export function Choice<T extends string>({
  id,
  value,
  onChange,
  options,
  disabled,
  className,
  label,
}: {
  id?: string
  value: T
  onChange: (v: T) => void
  options: readonly ChoiceOption<T>[]
  disabled?: boolean
  className?: string
  /** For a dropdown with no visible label. */
  label?: string
}) {
  return (
    <Select.Root value={value} onValueChange={v => onChange(v as T)} disabled={disabled}>
      <Select.Trigger
        id={id}
        aria-label={label}
        className={cn(
          'group flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 text-left text-sm transition-[border-color,box-shadow] outline-none hover:border-ring/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-ring data-[state=open]:ring-3 data-[state=open]:ring-ring/30 dark:bg-input/30',
          className,
        )}
      >
        <span className="truncate">
          <Select.Value />
        </span>
        <Select.Icon asChild>
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={6}
          className="z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) origin-(--radix-select-content-transform-origin) overflow-hidden rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/5 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:slide-in-from-top-1 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95"
        >
          <Select.Viewport>
            {options.map(o => (
              <Select.Item
                key={o.value}
                value={o.value}
                className="relative flex cursor-default items-center gap-2 rounded-md py-2 pr-8 pl-2.5 text-sm outline-none select-none data-highlighted:bg-muted data-[state=checked]:font-medium"
              >
                <span className="grid">
                  <Select.ItemText>{o.label}</Select.ItemText>
                  {o.hint && <span className="text-xs text-muted-foreground">{o.hint}</span>}
                </span>
                <Select.ItemIndicator className="absolute right-2.5 animate-in zoom-in-50">
                  <CheckIcon className="size-4 text-primary" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  )
}
