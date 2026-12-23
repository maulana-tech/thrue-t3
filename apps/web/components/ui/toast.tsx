'use client'
import { CheckCircle2Icon, CircleAlertIcon, InfoIcon, XIcon } from 'lucide-react'
import { Toast as T } from 'radix-ui'
import { type ReactNode, useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

type Tone = 'ok' | 'bad' | 'info'
type Item = { id: number; tone: Tone; title: ReactNode; body?: ReactNode }

// a tiny store: any component can raise a toast without a provider of its own
let items: Item[] = []
let next = 1
const listeners = new Set<(i: Item[]) => void>()
const emit = () => {
  for (const l of listeners) l(items)
}
function push(tone: Tone, title: ReactNode, body?: ReactNode) {
  items = [...items.slice(-3), { id: next++, tone, title, body }]
  emit()
}
const drop = (id: number) => {
  items = items.filter(i => i.id !== id)
  emit()
}

/** Short confirmation that something happened, in the corner; errors that block a form stay in the form. */
export const toast = {
  ok: (title: ReactNode, body?: ReactNode) => push('ok', title, body),
  bad: (title: ReactNode, body?: ReactNode) => push('bad', title, body),
  info: (title: ReactNode, body?: ReactNode) => push('info', title, body),
}

const ICON = { ok: CheckCircle2Icon, bad: CircleAlertIcon, info: InfoIcon }
const TONE = { ok: 'text-primary', bad: 'text-destructive', info: 'text-muted-foreground' }

export function Toaster() {
  const [list, setList] = useState<Item[]>(items)
  useEffect(() => {
    listeners.add(setList)
    return () => {
      listeners.delete(setList)
    }
  }, [])
  return (
    <T.Provider swipeDirection="right" duration={3500}>
      {list.map(i => {
        const Icon = ICON[i.tone]
        return (
          <T.Root
            key={i.id}
            onOpenChange={open => !open && drop(i.id)}
            className={cn(
              'group pointer-events-auto flex w-full items-start gap-3 rounded-xl border bg-popover p-3.5 pr-9 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/5',
              'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-4 data-[state=open]:zoom-in-95 data-[state=open]:duration-300',
              'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-right-8',
              'data-[swipe=move]:translate-x-(--radix-toast-swipe-move-x) data-[swipe=cancel]:translate-x-0 data-[swipe=cancel]:transition-transform data-[swipe=end]:animate-out data-[swipe=end]:slide-out-to-right-full',
            )}
          >
            <Icon className={cn('mt-0.5 size-4 shrink-0 animate-in zoom-in-50 duration-300', TONE[i.tone])} />
            <div className="grid min-w-0 gap-0.5">
              <T.Title className="font-medium">{i.title}</T.Title>
              {i.body && <T.Description className="text-xs break-words text-muted-foreground">{i.body}</T.Description>}
            </div>
            <T.Close
              aria-label="Dismiss"
              className="absolute top-2.5 right-2.5 rounded-md p-1 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-muted focus-visible:opacity-100"
            >
              <XIcon className="size-3.5" />
            </T.Close>
          </T.Root>
        )
      })}
      <T.Viewport className="fixed right-0 bottom-0 z-[100] flex w-full max-w-sm flex-col gap-2 p-4 outline-none" />
    </T.Provider>
  )
}
