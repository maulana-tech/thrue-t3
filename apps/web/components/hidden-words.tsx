'use client'
import { getTerms, type SavedTerms, setTerms } from '@thrue/ai-guard/gateway'
import { CheckIcon, LoaderIcon, LockIcon, XIcon } from 'lucide-react'
import { type ClipboardEvent, type KeyboardEvent, useCallback, useEffect, useState } from 'react'
import { field } from '@/components/form'
import { useSession } from '@/components/session'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { errorText } from '@/lib/text'
import { cn } from '@/lib/utils'

const MAX = 200
const split = (text: string) =>
  text
    .split(/[,\n;]/)
    .map(t => t.replace(/\s+/g, ' ').trim())
    .filter(t => t.length >= 2 && t.length <= 100)

/**
 * The words to hide that detection cannot know: names of people, companies, projects. Kept sealed in the enclave for
 * this account, and hidden in every ask and chat. Shown as chips; saved with the version it was read at.
 */
export function HiddenWords({ compact = false }: { compact?: boolean }) {
  const { call, preview } = useSession()
  const [saved, setSaved] = useState<SavedTerms | null>(null)
  const [terms, setLocal] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [state, setState] = useState<{ busy?: boolean; error?: string; done?: boolean }>({})
  const load = useCallback(async () => {
    try {
      const s = preview ? { version: 1, updated_at: 0, terms: ['PT Contoh Maju', 'Rina'] } : await getTerms(call)
      setSaved(s)
      setLocal(s.terms)
    } catch (e) {
      setState({ error: errorText(e) })
    }
  }, [call, preview])
  useEffect(() => {
    void load()
  }, [load])

  const add = (text: string) => {
    const next = [...terms]
    for (const t of split(text)) if (!next.some(n => n.toLowerCase() === t.toLowerCase())) next.push(t)
    setLocal(next.slice(0, MAX))
    setDraft('')
    setState({})
  }
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'Enter' || e.key === ',') && draft.trim()) {
      e.preventDefault()
      add(draft)
    } else if (e.key === 'Backspace' && !draft && terms.length) setLocal(terms.slice(0, -1))
  }
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text')
    if (/[,\n;]/.test(text)) {
      e.preventDefault()
      add(text)
    }
  }
  const dirty = !!saved && (terms.length !== saved.terms.length || terms.some((t, i) => t !== saved.terms[i]))
  const save = async () => {
    if (!saved) return
    setState({ busy: true })
    try {
      const pending = draft.trim() ? [...terms, ...split(draft)] : terms
      const s = await setTerms(call, saved.version, pending)
      setSaved(s)
      setLocal(s.terms)
      setDraft('')
      setState({ done: true })
      toast.ok('Words saved', `${s.terms.length} hidden in every ask and chat`)
    } catch (e) {
      setState({ error: errorText(e) })
    }
  }

  return (
    <div className="grid gap-2">
      {!compact && (
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            <LockIcon className="size-3.5 text-primary" /> Always hide
          </p>
          <span className="font-mono text-[10px] text-muted-foreground">
            {terms.length} / {MAX}
          </span>
        </div>
      )}
      <div className={cn(field, 'flex min-h-10 flex-wrap items-center gap-1.5 py-1.5')}>
        {terms.map(t => (
          <span
            key={t}
            className="inline-flex items-center gap-1 rounded-md bg-info px-2 py-0.5 text-xs text-info-foreground animate-in fade-in-0 zoom-in-90 duration-200"
          >
            {t}
            <button
              type="button"
              onClick={() => setLocal(terms.filter(x => x !== t))}
              aria-label={`Remove ${t}`}
              disabled={preview}
              className="rounded-sm opacity-70 transition-[opacity,transform] hover:scale-110 hover:opacity-100"
            >
              <XIcon className="size-3" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={keys}
          onPaste={paste}
          onBlur={() => draft.trim() && add(draft)}
          disabled={!saved || preview}
          placeholder={terms.length ? 'Add another…' : saved ? 'Names of people, companies, projects…' : 'Loading…'}
          aria-label="Add a word or name to hide"
          className="min-w-32 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Sealed in the enclave for your account and hidden in every ask and chat, also an agent’s. Enter or a comma adds one.
        </p>
        {(dirty || draft.trim()) && (
          <Button
            size="sm"
            className="animate-in fade-in-0 zoom-in-95 duration-200"
            onClick={() => void save()}
            disabled={state.busy || preview}
          >
            {state.busy ? <LoaderIcon className="animate-spin" /> : <CheckIcon />} Save list
          </Button>
        )}
      </div>
      {state.error && (
        <p className="text-xs text-destructive" role="alert">
          {state.error}{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            Load it again
          </button>
        </p>
      )}
    </div>
  )
}
