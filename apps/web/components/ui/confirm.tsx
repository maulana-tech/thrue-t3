'use client'
import { Popover } from 'radix-ui'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'

/**
 * Asks once before something that cannot be undone. `children` is the trigger; the question pops up beside it, and
 * Escape or a click outside cancels.
 */
export function Confirm({
  title,
  body,
  action,
  onConfirm,
  children,
}: {
  title: string
  body?: ReactNode
  action: string
  onConfirm: () => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 w-72 origin-(--radix-popover-content-transform-origin) rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg ring-1 ring-foreground/5 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-90 data-[state=open]:duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95"
        >
          <p className="text-sm font-medium">{title}</p>
          {body && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{body}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <Popover.Close asChild>
              <Button size="sm" variant="ghost">
                Cancel
              </Button>
            </Popover.Close>
            <Button
              size="sm"
              variant="destructive"
              autoFocus
              onClick={() => {
                setOpen(false)
                onConfirm()
              }}
            >
              {action}
            </Button>
          </div>
          <Popover.Arrow className="fill-popover" width={12} height={6} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
