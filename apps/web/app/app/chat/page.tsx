'use client'
import { chat, type Preset } from '@thrue/ai-guard/gateway'
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  CpuIcon,
  EyeOffIcon,
  HistoryIcon,
  Loader2Icon,
  PaperclipIcon,
  PlusIcon,
  RotateCcwIcon,
  SendIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
} from 'lucide-react'
import { type FormEvent, type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Counts } from '@/components/audit-table'
import { DocPicker } from '@/components/doc-picker'
import { Field, TextArea, TextInput } from '@/components/form'
import { HiddenWords } from '@/components/hidden-words'
import { Markdown } from '@/components/markdown'
import { ModelPicker } from '@/components/model-picker'
import { Banner } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { toast } from '@/components/ui/toast'
import { ago, type Chat, type ChatMessage, loadChats, newChat, OPEN_CHAT, saveChats, titleOf } from '@/lib/chats'
import { type DocMeta, getDoc, USE_DOC } from '@/lib/docs'
import { errorText, explain } from '@/lib/text'
import { cn } from '@/lib/utils'

const PRESETS: { value: Preset; title: string; body: string }[] = [
  { value: 'general', title: 'General', body: 'Hides personal data and secrets, keeps amounts' },
  { value: 'invoice', title: 'Invoice', body: 'Also hides amounts and wallets' },
  { value: 'payroll', title: 'Payroll', body: 'Strictest: every larger number is hidden' },
  { value: 'code-review', title: 'Code', body: 'Hides secrets, keeps amounts and addresses' },
]

const EXAMPLES = [
  'Draft a polite reminder to rina@example.com that invoice INV-2041 for EUR 5,000 is due on Friday.',
  'My IBAN is DE89 3704 0044 0532 0130 00. Write the payment details for my client as a short table.',
  'Explain in three bullets what a reentrancy bug is and how to prevent it.',
  'Summarise: "Call me on +62 812-3456-7890 before you send the payroll file."',
]

const splitTerms = (s: string) =>
  s
    .split(',')
    .map(t => t.trim())
    .filter(Boolean)

const COLUMN = 'mx-auto w-full max-w-3xl'

export default function ChatPage() {
  const { did, call, model, preview } = useSession()
  const [chats, setChats] = useState<Chat[]>([])
  const [id, setId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [modelOpen, setModelOpen] = useState(false)
  const [docOpen, setDocOpen] = useState(false)
  // a document put into the composer, to ask about
  const [attach, setAttach] = useState<{ at: number; text: string } | null>(null)
  const pickDoc = (d: DocMeta, text: string) => setAttach({ at: Date.now(), text: `About the document "${d.name}":\n\n${text}\n\n---\n` })
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once, when the page opens
  useEffect(() => {
    const doc = sessionStorage.getItem(USE_DOC)
    if (!doc) return
    sessionStorage.removeItem(USE_DOC)
    getDoc(call, doc)
      .then(r => pickDoc(r.doc, r.text))
      .catch(() => toast.bad('Could not open the document'))
  }, [])
  // whose conversations are in `chats`; nothing is saved before they are loaded, or the stored ones would be overwritten
  const [owner, setOwner] = useState<string | null>(null)

  useEffect(() => {
    setChats(loadChats(did))
    setOwner(did)
    const open = sessionStorage.getItem(OPEN_CHAT)
    if (open) {
      sessionStorage.removeItem(OPEN_CHAT)
      setId(open)
    }
  }, [did])
  useEffect(() => {
    if (owner === did) saveChats(did, chats)
  }, [owner, did, chats])

  // a conversation that is not started yet lives here until its first message
  const [draft, setDraft] = useState<Chat>(() => newChat())
  const current = chats.find(c => c.id === id) ?? draft
  const update = useCallback((chatId: string, change: (c: Chat) => Chat) => {
    setChats(list => {
      const at = list.findIndex(c => c.id === chatId)
      if (at < 0) return list
      const next = change(list[at]!)
      return [next, ...list.slice(0, at), ...list.slice(at + 1)]
    })
  }, [])
  const setOption = (change: Partial<Pick<Chat, 'preset' | 'terms' | 'system'>>) =>
    id && chats.some(c => c.id === id) ? update(id, c => ({ ...c, ...change })) : setDraft(d => ({ ...d, ...change }))

  const unconnected = !!model && !model.apiKey
  const modelName = model?.model ?? 'Built-in model'

  /** Asks with the conversation up to `upTo` and appends the reply. */
  const ask = async (target: Chat, messages: ChatMessage[]) => {
    if (busy) return
    if (unconnected) {
      setModelOpen(true)
      return
    }
    const chatId = target.id
    const started = {
      ...target,
      messages,
      updated: Date.now(),
      title: target.messages.length ? target.title : titleOf(messages.at(-1)!.content),
    }
    setChats(list => [started, ...list.filter(c => c.id !== chatId)])
    setId(chatId)
    setBusy(true)
    const t0 = performance.now()
    let reply: ChatMessage
    try {
      const turns = messages.flatMap(m => (m.role === 'error' ? [] : [{ role: m.role, content: m.content }]))
      const provider = model?.apiKey ? { ...model, apiKey: model.apiKey } : undefined
      const r = await chat(call, {
        messages: turns,
        preset: target.preset,
        system: target.system.trim() || undefined,
        redactTerms: splitTerms(target.terms),
        provider,
      })
      reply =
        r.status === 'ok'
          ? {
              role: 'assistant',
              content: r.answer,
              redactions: r.redactions,
              audit_ref: r.audit_ref,
              model: modelName,
              seconds: (performance.now() - t0) / 1000,
              truncated: r.truncated,
              unrestored: r.unresolved_placeholders + r.withheld_placeholders,
            }
          : { role: 'error', content: explain(r.code) }
    } catch (e) {
      reply = { role: 'error', content: errorText(e) }
    }
    update(chatId, c => ({ ...c, messages: [...c.messages, reply], updated: Date.now() }))
    setBusy(false)
  }

  const send = (text: string) => {
    const content = text.trim()
    if (!content) return false
    void ask(current, [...current.messages.filter(m => m.role !== 'error'), { role: 'user', content }])
    // the document went with this message; a composer that mounts next must not put it back
    setAttach(null)
    if (current.id === draft.id) setDraft(newChat(current.preset))
    return true
  }
  const retry = () =>
    void ask(
      current,
      current.messages.filter(m => m.role !== 'error'),
    )
  const startNew = () => {
    setId(null)
    setDraft(newChat(current.preset))
    setHistoryOpen(false)
  }
  const open = (chatId: string) => {
    setId(chatId)
    setHistoryOpen(false)
  }
  const remove = (chatId: string) => {
    setChats(list => list.filter(c => c.id !== chatId))
    if (chatId === id) setId(null)
  }

  const history = <HistoryList chats={chats} current={id} busy={busy} onOpen={open} onRemove={remove} onNew={startNew} canNew={!!id} />
  const preset = PRESETS.find(p => p.value === current.preset) ?? PRESETS[0]!
  const terms = splitTerms(current.terms).length

  const composer = (
    <Composer
      busy={busy}
      disabled={unconnected}
      placeholder={current.messages.length ? 'Reply…' : 'Ask anything. Sensitive values are hidden before it leaves.'}
      onSend={send}
      autoFocus
      attach={attach}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground"
        aria-label="Use a document"
        title="Use a document"
        onClick={() => setDocOpen(true)}
        disabled={unconnected}
      >
        <PaperclipIcon />
      </Button>
      <DocPicker open={docOpen} onOpenChange={setDocOpen} onPick={pickDoc} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" aria-label={`Kind of text: ${preset.title}`}>
            <EyeOffIcon />
            {preset.title}
            <ChevronDownIcon className="opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuLabel>What to hide</DropdownMenuLabel>
          {PRESETS.map(p => (
            <DropdownMenuItem key={p.value} onSelect={() => setOption({ preset: p.value })} className="items-start gap-2">
              <CheckIcon className={cn('mt-0.5 size-4', p.value === current.preset ? 'opacity-100' : 'opacity-0')} />
              <span className="grid">
                <span className="font-medium">{p.title}</span>
                <span className="text-xs text-muted-foreground">{p.body}</span>
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setOptionsOpen(true)}>
        <SlidersHorizontalIcon />
        Options
        {(terms > 0 || current.system.trim()) && (
          <span className="rounded-full bg-muted px-1.5 font-mono text-[10px]">{terms + (current.system.trim() ? 1 : 0)}</span>
        )}
      </Button>
    </Composer>
  )

  return (
    <div className="flex h-[calc(100svh-3.5rem)] min-h-0">
      <aside className="hidden w-64 shrink-0 flex-col border-r md:flex">{history}</aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2 sm:px-4">
          <Button variant="ghost" size="sm" className="md:hidden" onClick={() => setHistoryOpen(true)} aria-label="Conversations">
            <HistoryIcon />
            <span className="sr-only sm:not-sr-only">History</span>
          </Button>
          <p className="min-w-0 truncate text-sm font-medium">{current.messages.length ? current.title : 'New conversation'}</p>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="outline" size="sm" onClick={() => setModelOpen(true)} className="max-w-56">
              <CpuIcon />
              <span className="truncate">{modelName}</span>
              {unconnected && (
                <>
                  <span className="size-1.5 shrink-0 rounded-full bg-warn" />
                  <span className="sr-only">not connected</span>
                </>
              )}
            </Button>
            <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={startNew} disabled={!id} aria-label="New conversation">
              <PlusIcon />
            </Button>
          </div>
        </div>

        {preview && (
          <div className="shrink-0 px-4 pt-3">
            <Banner tone="warn" role="status" className={COLUMN}>
              Preview: every question gets the same sample answer, and nothing is sent.
            </Banner>
          </div>
        )}
        {unconnected && (
          <div className="shrink-0 px-4 pt-3">
            <Banner tone="warn" role="status" className={COLUMN}>
              Your own provider is chosen but not connected in this tab. Connect it under the model button, or switch to the built-in model.
            </Banner>
          </div>
        )}

        {current.messages.length === 0 && !busy ? (
          <div className="flex min-h-0 flex-1 flex-col justify-center overflow-y-auto px-4 py-8">
            <div className="mx-auto w-full max-w-xl space-y-6">
              <div className="text-center">
                <span className="mx-auto grid size-11 place-items-center rounded-full bg-primary text-primary-foreground">
                  <ShieldCheckIcon className="size-5" />
                </span>
                <h1 className="mt-3 text-lg font-medium tracking-tight">Chat with a model, keep your data</h1>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  Each message goes encrypted to the enclave. Accounts, e-mail addresses, phone numbers and keys are swapped for
                  placeholders before the model sees them, and put back in the answer.
                </p>
              </div>
              {composer}
              <ul className="space-y-2">
                {EXAMPLES.map(ex => (
                  <li key={ex}>
                    <button
                      type="button"
                      onClick={() => send(ex)}
                      disabled={busy || unconnected}
                      className="group flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm transition-colors outline-none hover:border-foreground/30 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <span className="flex-1">{ex}</span>
                      <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
              <p className="text-center text-xs text-muted-foreground">
                Detection is a safeguard, not a guarantee. Names are hidden when you list them under Options.
              </p>
            </div>
          </div>
        ) : (
          <Transcript chat={current} busy={busy} onRetry={retry} footer={composer} />
        )}
      </div>

      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="left" closeLabel="Close conversations" className="p-0">
          <SheetTitle className="sr-only">Conversations</SheetTitle>
          <SheetDescription className="sr-only">Your conversations in this browser.</SheetDescription>
          {history}
        </SheetContent>
      </Sheet>

      <Sheet open={optionsOpen} onOpenChange={setOptionsOpen}>
        <SheetContent side="right" closeLabel="Close options" className="gap-6 overflow-y-auto p-6 sm:max-w-md">
          <div>
            <SheetTitle className="text-base font-medium">Conversation options</SheetTitle>
            <SheetDescription className="mt-1 text-muted-foreground">These apply to every message in this conversation.</SheetDescription>
          </div>
          <HiddenWords />
          <Field
            label="Also hide in this conversation"
            htmlFor="chat-terms"
            hint="Separated by commas. Kept with the conversation in this browser."
          >
            <TextInput
              id="chat-terms"
              value={current.terms}
              onChange={e => setOption({ terms: e.target.value })}
              placeholder="PT Contoh Maju, Rina"
            />
          </Field>
          <Field label="Instructions for the model" htmlFor="chat-system" hint="Sent with every turn, and redacted like the messages.">
            <TextArea
              id="chat-system"
              rows={6}
              maxLength={4000}
              value={current.system}
              onChange={e => setOption({ system: e.target.value })}
              placeholder="Answer in Indonesian, briefly."
            />
          </Field>
        </SheetContent>
      </Sheet>

      <Sheet open={modelOpen} onOpenChange={setModelOpen}>
        <SheetContent side="right" closeLabel="Close model" className="overflow-y-auto p-4 sm:max-w-lg">
          <SheetTitle className="sr-only">Model</SheetTitle>
          <SheetDescription className="sr-only">Choose who answers.</SheetDescription>
          <div className="pt-8">
            <ModelPicker />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

function HistoryList({
  chats,
  current,
  busy,
  canNew,
  onOpen,
  onRemove,
  onNew,
}: {
  chats: Chat[]
  current: string | null
  busy: boolean
  canNew: boolean
  onOpen: (id: string) => void
  onRemove: (id: string) => void
  onNew: () => void
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 p-2">
        <Button variant="outline" size="sm" className="w-full justify-start" onClick={onNew} disabled={!canNew}>
          <PlusIcon />
          New conversation
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {chats.length === 0 ? (
          <p className="px-2.5 py-2 text-xs leading-relaxed text-muted-foreground">
            Nothing asked yet. Conversations are kept in this browser only, never on a server.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {chats.map(c => (
              <li key={c.id} className="group/row relative">
                <button
                  type="button"
                  onClick={() => onOpen(c.id)}
                  aria-current={c.id === current ? 'true' : undefined}
                  className={cn(
                    'w-full rounded-md px-2.5 py-2 pr-8 text-left transition-colors hover:bg-muted/60',
                    c.id === current && 'bg-muted',
                  )}
                >
                  <span className="block truncate text-xs leading-snug">{c.title}</span>
                  <span className="mt-0.5 block font-mono text-[10px] text-muted-foreground">
                    {c.messages.filter(m => m.role !== 'error').length} messages · {ago(c.updated)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(c.id)}
                  disabled={busy && c.id === current}
                  aria-label={`Delete conversation: ${c.title}`}
                  className="absolute top-1.5 right-1.5 rounded-md p-1 text-muted-foreground opacity-60 transition-opacity hover:text-destructive hover:opacity-100 focus-visible:opacity-100 md:opacity-0 md:group-hover/row:opacity-100"
                >
                  <Trash2Icon className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function Transcript({ chat, busy, onRetry, footer }: { chat: Chat; busy: boolean; onRetry: () => void; footer: ReactNode }) {
  const bottom = useRef<HTMLDivElement>(null)
  const count = chat.messages.length
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when a message arrives or the work starts
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [count, busy, chat.id])
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto" aria-live="polite">
        <div className={cn(COLUMN, 'space-y-6 px-4 py-6 sm:px-5')}>
          {chat.messages.map((m, i) =>
            // the list only grows at its end, so a position names a message
            m.role === 'user' ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: append-only
              <div key={i} className="flex justify-end">
                <p className="max-w-[85%] rounded-xl rounded-br-sm bg-primary px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-primary-foreground">
                  {m.content}
                </p>
              </div>
            ) : m.role === 'error' ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: append-only
              <div key={i} className="space-y-2">
                <Speaker name="ai-guard" />
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 p-4">
                  <p className="text-sm text-destructive">{m.content}</p>
                  {i === count - 1 && (
                    <Button variant="outline" size="sm" onClick={onRetry} disabled={busy}>
                      <RotateCcwIcon />
                      Try again
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: append-only
              <Answer key={i} message={m} />
            ),
          )}
          {busy && (
            <div className="space-y-2">
              <Speaker name="ai-guard">
                <span className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                  <Loader2Icon className="size-3 animate-spin" />
                  working in the enclave…
                </span>
              </Speaker>
              <Steps />
            </div>
          )}
          <div ref={bottom} />
        </div>
      </div>
      <div className="shrink-0 bg-background">
        <div className={cn(COLUMN, 'px-4 py-3 sm:px-5')}>{footer}</div>
      </div>
    </div>
  )
}

function Speaker({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
        <ShieldCheckIcon className="size-3" />
      </span>
      <span className="text-xs font-medium">{name}</span>
      {children}
    </div>
  )
}

/** What the enclave is doing, shown while the reply is out. The timing is a guide: the call reports nothing until it ends. */
function Steps() {
  const steps = ['Hiding sensitive values', 'Asking the model', 'Putting the values back']
  const [at, setAt] = useState(0)
  useEffect(() => {
    const t = [setTimeout(() => setAt(1), 900), setTimeout(() => setAt(2), 9000)]
    return () => t.forEach(clearTimeout)
  }, [])
  return (
    <ol className="grid gap-1.5 rounded-lg border p-4 text-xs">
      {steps.map((s, i) => (
        <li key={s} className={cn('flex items-center gap-2', i > at && 'text-muted-foreground/60')}>
          {i < at ? (
            <CheckIcon className="size-3.5 text-primary" />
          ) : i === at ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : (
            <span className="size-3.5" />
          )}
          {s}
        </li>
      ))}
    </ol>
  )
}

function Answer({ message: m }: { message: Extract<ChatMessage, { role: 'assistant' }> }) {
  const [copied, setCopied] = useState(false)
  const hidden = useMemo(() => m.redactions.reduce((n, c) => n + c.count, 0), [m.redactions])
  const copy = async () => {
    await navigator.clipboard.writeText(m.content)
    toast.ok('Answer copied')
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="space-y-2">
      <Speaker name={m.model}>
        <span className="font-mono text-[11px] text-muted-foreground/80">· {m.seconds.toFixed(1)} s</span>
      </Speaker>
      <div className="rounded-lg border bg-muted/40 p-4">
        <Markdown>{m.content}</Markdown>
      </div>
      {m.truncated && <Banner tone="warn">The answer was cut off at the length limit.</Banner>}
      {!!m.unrestored && (
        <Banner tone="warn">
          Some placeholders were not turned back into values, because the model changed them or put them in a link.
        </Banner>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <EyeOffIcon className="size-3.5" />
          {hidden ? 'Hidden from the model' : 'Nothing needed hiding'}
        </span>
        {hidden > 0 && <Counts counts={m.redactions} />}
        <span className="ml-auto flex items-center gap-1">
          <span className="font-mono text-[10px]" title="Audit entry">
            …{m.audit_ref.slice(-10)}
          </span>
          <Button variant="ghost" size="icon-sm" onClick={copy} aria-label="Copy answer">
            {copied ? <CheckIcon /> : <CopyIcon />}
          </Button>
        </span>
      </div>
    </div>
  )
}

function Composer({
  busy,
  disabled,
  placeholder,
  onSend,
  autoFocus,
  attach,
  children,
}: {
  busy: boolean
  disabled: boolean
  placeholder: string
  onSend: (text: string) => boolean
  autoFocus?: boolean
  attach?: { at: number; text: string } | null
  children: ReactNode
}) {
  const [text, setText] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  // a document goes before what is typed, and the caret after it for the question
  useEffect(() => {
    if (!attach) return
    setText(t => attach.text + t)
    requestAnimationFrame(() => {
      const el = field.current
      el?.focus()
      el?.setSelectionRange(el.value.length, el.value.length)
      if (el) el.scrollTop = el.scrollHeight
    })
  }, [attach])
  // grow with the text, up to a limit
  // biome-ignore lint/correctness/useExhaustiveDependencies: measure again whenever the text changes
  useEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 224)}px`
  }, [text])
  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (!busy && !disabled && onSend(text)) setText('')
  }
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }
  const size = new TextEncoder().encode(text).length
  return (
    <form onSubmit={submit} className="rounded-xl border bg-card p-3 shadow-sm focus-within:ring-2 focus-within:ring-ring/40">
      <label htmlFor="chat-message" className="sr-only">
        Message
      </label>
      <textarea
        id="chat-message"
        ref={field}
        rows={2}
        value={text}
        maxLength={32_000}
        // biome-ignore lint/a11y/noAutofocus: the page is the composer
        autoFocus={autoFocus}
        onChange={e => setText(e.target.value)}
        onKeyDown={keys}
        placeholder={placeholder}
        className="max-h-56 min-h-12 w-full resize-none bg-transparent px-1 py-1 text-sm leading-relaxed outline-none placeholder:text-muted-foreground/70"
      />
      <div className="mt-2 flex items-center justify-between gap-2 border-t pt-2">
        <div className="flex min-w-0 items-center gap-0.5">{children}</div>
        <div className="flex items-center gap-2">
          {size > 24_000 && <span className="font-mono text-[10px] text-muted-foreground">{Math.round(size / 1024)} / 32 KiB</span>}
          <Button type="submit" size="sm" disabled={busy || disabled || !text.trim()} aria-label="Send message">
            {busy ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
            Send
          </Button>
        </div>
      </div>
    </form>
  )
}
