'use client'
import { type AskResult, ask, type Preset } from '@thrue/ai-guard/gateway'
import {
  CheckIcon,
  CodeIcon,
  CopyIcon,
  CpuIcon,
  EyeOffIcon,
  FileTextIcon,
  LanguagesIcon,
  MailIcon,
  MessagesSquareIcon,
  ReceiptIcon,
  SendIcon,
  SparklesIcon,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useState } from 'react'
import { Counts } from '@/components/audit-table'
import { DocPicker } from '@/components/doc-picker'
import { Field, Submit, TextArea, TextInput, useAction } from '@/components/form'
import { HiddenWords } from '@/components/hidden-words'
import { Markdown } from '@/components/markdown'
import { ModelPicker } from '@/components/model-picker'
import { Banner, Card, Empty, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { toast } from '@/components/ui/toast'
import { loadChats, newChat, OPEN_CHAT, saveChats, titleOf } from '@/lib/chats'
import { type DocMeta, getDoc, USE_DOC } from '@/lib/docs'
import { SAMPLE } from '@/lib/preview'
import { explain } from '@/lib/text'
import { cn } from '@/lib/utils'

const PRESETS: { value: Preset; title: string }[] = [
  { value: 'general', title: 'General' },
  { value: 'invoice', title: 'Invoice' },
  { value: 'payroll', title: 'Payroll' },
  { value: 'code-review', title: 'Code' },
]
const HINT: Record<Preset, string> = {
  general: 'Hides personal data and secrets, keeps amounts.',
  invoice: 'Also hides amounts and wallets.',
  payroll: 'Strictest: every larger number is hidden.',
  'code-review': 'Hides secrets, keeps amounts and addresses.',
}

const TASKS = [
  { icon: MailIcon, title: 'Reply to an e-mail', preset: 'invoice', instruction: 'Write a short, polite reply to this e-mail.' },
  {
    icon: ReceiptIcon,
    title: 'Summarise an invoice',
    preset: 'invoice',
    instruction: 'Summarise this invoice: who, what, how much, when it is due.',
  },
  { icon: FileTextIcon, title: 'Check a payroll file', preset: 'payroll', instruction: 'List anything unusual in this payroll data.' },
  { icon: CodeIcon, title: 'Review code', preset: 'code-review', instruction: 'Review this code for security and payment risks.' },
  { icon: LanguagesIcon, title: 'Translate', preset: 'general', instruction: 'Translate this into English, keeping the tone.' },
] as const

const splitTerms = (s: string) =>
  s
    .split(',')
    .map(t => t.trim())
    .filter(Boolean)

export default function AskPage() {
  const { call, preview, model, did } = useSession()
  const router = useRouter()
  const [instruction, setInstruction] = useState(preview ? SAMPLE.instruction : '')
  const [input, setInput] = useState(preview ? SAMPLE.input : '')
  const [terms, setTerms] = useState(preview ? SAMPLE.terms : '')
  const [preset, setPreset] = useState<Preset>(preview ? 'invoice' : 'general')
  const [modelOpen, setModelOpen] = useState(false)
  const [docOpen, setDocOpen] = useState(false)
  const [doc, setDoc] = useState<string | null>(null)
  const pickDoc = (d: DocMeta, text: string) => {
    setInput(text)
    setDoc(d.name)
    if (d.source === 'code' || d.source === 'json') setPreset('code-review')
    else if (d.source === 'csv') setPreset('payroll')
  }
  // a document sent here from the documents page, by id
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once, when the page opens
  useEffect(() => {
    const id = sessionStorage.getItem(USE_DOC)
    if (!id) return
    sessionStorage.removeItem(USE_DOC)
    getDoc(call, id)
      .then(r => pickDoc(r.doc, r.text))
      .catch(() => toast.bad('Could not open the document'))
  }, [])
  const [copied, setCopied] = useState(false)
  const [took, setTook] = useState(0)
  const unconnected = !!model && !model.apiKey
  const { pending, data, error, start } = useAction(async (): Promise<AskResult> => {
    // falling back to the built-in model would send the text to someone the user did not choose
    if (unconnected) throw new Error('Connect your provider first, or choose the built-in model.')
    const provider = model?.apiKey ? { ...model, apiKey: model.apiKey } : undefined
    const t0 = performance.now()
    const r = await ask(call, { instruction, input, preset, provider, redactTerms: splitTerms(terms) })
    setTook((performance.now() - t0) / 1000)
    return r
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void start()
  }
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    toast.ok('Answer copied')
    setTimeout(() => setCopied(false), 1500)
  }
  /** Carries this task and its answer into a new conversation. */
  const continueInChat = (answer: string, r: Extract<AskResult, { status: 'ok' }>) => {
    const c = newChat(preset)
    const first = `${instruction.trim()}\n\n${input.trim()}`
    c.title = titleOf(instruction || input)
    c.terms = terms
    c.messages = [
      { role: 'user', content: first },
      {
        role: 'assistant',
        content: answer,
        redactions: r.redactions,
        audit_ref: r.audit_ref,
        model: model?.model ?? 'Built-in model',
        seconds: took,
      },
    ]
    saveChats(did, [c, ...loadChats(did)])
    sessionStorage.setItem(OPEN_CHAT, c.id)
    router.push('/app/chat')
  }
  const size = new TextEncoder().encode(input).length

  return (
    <>
      <PageHeader
        label="Ask AI"
        title="Quick task"
        actions={
          <Button variant="outline" onClick={() => setModelOpen(true)}>
            <CpuIcon />
            {model?.model ?? 'Built-in model'}
            {unconnected && <span className="size-1.5 rounded-full bg-warn" />}
          </Button>
        }
      >
        Paste a text, say what to do with it. The enclave hides the sensitive values, asks the model, then puts them back.
      </PageHeader>

      <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Tasks">
        {TASKS.map(t => (
          <li key={t.title} className="shrink-0">
            <button
              type="button"
              aria-pressed={instruction === t.instruction}
              disabled={preview}
              onClick={() => {
                setInstruction(t.instruction)
                setPreset(t.preset)
              }}
              className={cn(
                'flex shrink-0 items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm transition-colors hover:border-ring disabled:opacity-60',
                instruction === t.instruction && 'border-primary ring-2 ring-ring',
              )}
            >
              <t.icon className="size-4 text-primary" />
              {t.title}
            </button>
          </li>
        ))}
      </ul>

      {unconnected && (
        <Banner tone="warn">
          Your own provider is chosen but not connected in this tab.{' '}
          <button type="button" className="underline" onClick={() => setModelOpen(true)}>
            Connect it
          </button>{' '}
          or switch to the built-in model.
        </Banner>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card>
          <form onSubmit={submit} className="grid gap-5">
            <Field label="What to do" htmlFor="instruction">
              <TextInput
                id="instruction"
                required
                maxLength={4000}
                readOnly={preview}
                value={instruction}
                onChange={e => setInstruction(e.target.value)}
                placeholder="Summarise this e-mail"
              />
            </Field>
            <Field label="Text or code" htmlFor="input" hint={size > 24_000 ? `${Math.round(size / 1024)} of 32 KiB` : 'Up to 32 KiB.'}>
              <TextArea
                id="input"
                required
                rows={10}
                readOnly={preview}
                value={input}
                onChange={e => {
                  setInput(e.target.value)
                  if (!e.target.value) setDoc(null)
                }}
                placeholder="Paste the e-mail, invoice, payroll rows or code here."
              />
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Button type="button" variant="outline" size="sm" onClick={() => setDocOpen(true)} disabled={preview}>
                  <FileTextIcon /> From documents
                </Button>
                {doc && (
                  <span className="truncate">
                    Using <span className="font-medium text-foreground">{doc}</span>
                  </span>
                )}
              </div>
            </Field>
            <div className="grid gap-1.5">
              <span className="text-sm font-medium" aria-hidden>
                Kind of text
              </span>
              <fieldset className="inline-flex w-fit rounded-lg border p-0.5">
                <legend className="sr-only">Kind of text</legend>
                {PRESETS.map(p => (
                  <button
                    key={p.value}
                    type="button"
                    aria-pressed={preset === p.value}
                    disabled={preview}
                    onClick={() => setPreset(p.value)}
                    className={cn(
                      'rounded-md px-3 py-1 text-sm transition-colors',
                      preset === p.value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {p.title}
                  </button>
                ))}
              </fieldset>
              <span className="text-xs text-muted-foreground">{HINT[preset]}</span>
            </div>
            <HiddenWords />
            <DocPicker open={docOpen} onOpenChange={setDocOpen} onPick={pickDoc} />
            <Field label="Also hide, this time only" htmlFor="terms" hint="Separated by commas.">
              <TextInput id="terms" readOnly={preview} value={terms} onChange={e => setTerms(e.target.value)} placeholder="Optional" />
            </Field>
            <Submit pending={pending} disabled={unconnected} icon={<SendIcon />} className="justify-self-start">
              Ask
            </Submit>
          </form>
        </Card>

        <Card title="Answer" className="xl:sticky xl:top-20">
          {error ? (
            <Banner tone="bad" role="alert">
              {error}
            </Banner>
          ) : data ? (
            <div className="grid gap-5">
              {data.status === 'ok' ? (
                <>
                  <div className="rounded-lg border bg-muted/40 p-4">
                    <Markdown>{data.answer}</Markdown>
                  </div>
                  {data.truncated && <Banner tone="warn">The answer was cut off at the length limit.</Banner>}
                  {data.unresolved_placeholders + data.withheld_placeholders > 0 && (
                    <Banner tone="warn">
                      Some placeholders were not turned back into values, because the model changed them or put them in a link.
                    </Banner>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={() => void copy(data.answer)}>
                      {copied ? <CheckIcon /> : <CopyIcon />} {copied ? 'Copied' : 'Copy'}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => continueInChat(data.answer, data)} disabled={preview}>
                      <MessagesSquareIcon /> Continue in chat
                    </Button>
                  </div>
                </>
              ) : (
                <Banner tone="bad" role="alert">
                  {explain(data.code)}
                </Banner>
              )}
              <div className="grid gap-2 border-t pt-4">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <EyeOffIcon className="size-3.5" /> Hidden from the model
                  {took > 0 && <span className="ml-auto font-mono">{took.toFixed(1)} s</span>}
                </p>
                <Counts counts={data.redactions} />
                <p className="font-mono text-[11px] break-all text-muted-foreground">Audit {data.audit_ref}</p>
              </div>
            </div>
          ) : (
            <Empty title={pending ? 'Working in the enclave…' : 'No answer yet'}>
              {pending ? (
                'Hiding the values, asking the model, putting them back. This can take up to 30 seconds.'
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <SparklesIcon className="size-3.5" /> Pick a task above, or write your own. Detection is a safeguard, not a guarantee.
                </span>
              )}
            </Empty>
          )}
        </Card>
      </div>

      <Sheet open={modelOpen} onOpenChange={setModelOpen}>
        <SheetContent side="right" closeLabel="Close model" className="overflow-y-auto p-4 sm:max-w-lg">
          <SheetTitle className="sr-only">Model</SheetTitle>
          <SheetDescription className="sr-only">Choose who answers.</SheetDescription>
          <div className="pt-8">
            <ModelPicker />
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
