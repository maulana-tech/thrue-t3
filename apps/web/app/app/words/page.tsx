'use client'
import { getTerms, type SavedTerms, setTerms } from '@thrue/ai-guard/gateway'
import {
  ArrowDownAZIcon,
  ArrowUpAZIcon,
  DownloadIcon,
  EyeOffIcon,
  FileUpIcon,
  LockIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { type FormEvent, Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAction, useLoad } from '@/components/form'
import { Banner, Card, PageHeader, Stat } from '@/components/pieces'
import { useSession } from '@/components/session'
import { SaveBar } from '@/components/settings'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/ui/confirm'
import { toast } from '@/components/ui/toast'
import { formatTime } from '@/lib/text'
import { cn } from '@/lib/utils'

/** What the enclave keeps: at most 200 words and names of 2 to 100 characters. */
const MAX = 200
const clean = (t: string) => t.replace(/\s+/g, ' ').trim()
const valid = (t: string) => t.length >= 2 && t.length <= 100
const split = (text: string) =>
  text
    .split(/[,\n;\t]/)
    .map(clean)
    .filter(Boolean)
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

type Status = 'saved' | 'new' | 'removed'
type Row = { word: string; status: Status }

/** Saved words, words added since, and saved words taken out since, in one list. */
function rowsOf(saved: string[], current: string[]): Row[] {
  const rows: Row[] = current.map(w => ({ word: w, status: saved.some(s => s === w) ? 'saved' : 'new' }))
  for (const s of saved) if (!current.includes(s)) rows.push({ word: s, status: 'removed' })
  return rows
}

const STATUS: Record<Status, { label: string; className: string }> = {
  saved: { label: 'Saved', className: 'bg-ok text-ok-foreground' },
  new: { label: 'New', className: 'bg-info text-info-foreground' },
  removed: { label: 'Removed', className: 'bg-bad text-bad-foreground' },
}

/** Marks each saved word in a sample text, as the enclave would hide it. Detection of other values is not shown. */
function Preview({ words }: { words: string[] }) {
  const [text, setText] = useState('')
  const parts = useMemo(() => {
    const list = [...words].filter(valid).sort((a, b) => b.length - a.length)
    if (!text || !list.length) return null
    const esc = list.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    return text.split(new RegExp(`(${esc.join('|')})`, 'gi'))
  }, [text, words])
  const hits = parts ? parts.filter((_, i) => i % 2 === 1).length : 0
  return (
    <Card
      title="Try it"
      description="Paste a text to see which of these words would be hidden. Only this list, not the other detection."
      className="xl:sticky xl:top-20"
    >
      <div className="grid gap-3">
        <textarea
          aria-label="Sample text"
          rows={5}
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder="Hi Rina, the PT Contoh Maju invoice is attached…"
          className="w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm leading-relaxed outline-none transition-[border-color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
        />
        {parts && (
          <div className="grid gap-2 animate-in fade-in-0">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <EyeOffIcon className="size-3.5" /> What the model would get · {hits} {hits === 1 ? 'word' : 'words'} hidden
            </p>
            <p className="rounded-lg border bg-muted/40 p-3 text-sm leading-relaxed whitespace-pre-wrap">
              {parts.map((p, i) =>
                i % 2 === 1 ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the parts follow the text, in order
                  <mark key={i} className="rounded bg-foreground px-1 font-mono text-[11px] text-background">
                    [NAME_{Math.ceil(i / 2)}]
                  </mark>
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the parts follow the text, in order
                  <Fragment key={i}>{p}</Fragment>
                ),
              )}
            </p>
          </div>
        )}
      </div>
    </Card>
  )
}

function Editor({ saved, onSaved }: { saved: SavedTerms; onSaved: (s: SavedTerms) => void }) {
  const { call, preview } = useSession()
  const [words, setWords] = useState<string[]>(saved.terms)
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState<'added' | 'az' | 'za'>('added')
  const [picked, setPicked] = useState<string[]>([])
  const [editing, setEditing] = useState<{ word: string; value: string } | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const draftRef = useRef<HTMLInputElement>(null)

  const add = (text: string) => {
    const next = [...words]
    let skipped = 0
    for (const t of split(text)) {
      if (!valid(t) || next.some(n => same(n, t))) skipped++
      else if (next.length < MAX) next.push(t)
      else skipped++
    }
    const added = next.length - words.length
    setWords(next)
    setDraft('')
    setNote(skipped ? `${added} added, ${skipped} left out: already on the list, too short or long, or over ${MAX}.` : null)
    return added
  }
  const remove = (list: string[]) => {
    setWords(ws => ws.filter(w => !list.includes(w)))
    setPicked([])
  }
  const restore = (w: string) => setWords(ws => (ws.includes(w) ? ws : [...ws, w]))
  const rename = (from: string, to: string) => {
    const t = clean(to)
    if (!valid(t)) return setNote('A word needs 2 to 100 characters.')
    if (words.some(w => w !== from && same(w, t))) return setNote(`${t} is already on the list.`)
    setWords(ws => ws.map(w => (w === from ? t : w)))
    setEditing(null)
    setNote(null)
  }

  const rows = rowsOf(saved.terms, words)
  const shown = rows
    .filter(r => !query || r.word.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (order === 'az' ? a.word.localeCompare(b.word) : order === 'za' ? b.word.localeCompare(a.word) : 0))
  const dirty = words.length !== saved.terms.length || words.some((w, i) => w !== saved.terms[i])
  const added = rows.filter(r => r.status === 'new').length
  const removed = rows.filter(r => r.status === 'removed').length
  const live = shown.filter(r => r.status !== 'removed').map(r => r.word)
  const allPicked = live.length > 0 && live.every(w => picked.includes(w))

  const save = useAction(async () => {
    const s = await setTerms(call, saved.version, words)
    toast.ok('Words saved', `${s.terms.length} hidden in every chat, quick task and agent call`)
    onSaved(s)
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void save.start()
  }
  const exportCsv = () => {
    const body = ['word', ...words.map(w => (/[",\n]/.test(w) ? `"${w.replace(/"/g, '""')}"` : w))].join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([body], { type: 'text/csv' }))
    a.download = 'hidden-words.csv'
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const importFile = async (f: File | undefined) => {
    if (!f) return
    if (f.size > 64 * 1024) return setNote('The file is larger than 64 KB.')
    const text = (await f.text()).replace(/^word\s*\n/i, '').replace(/"/g, '')
    const n = add(text)
    toast.info(`${n} ${n === 1 ? 'word' : 'words'} added from ${f.name}`, 'Save to keep them.')
  }

  return (
    <form onSubmit={submit} className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Words" value={`${words.length} / ${MAX}`} hint={`${MAX - words.length} free`} icon={<LockIcon />} />
        <Stat label="Version" value={saved.version} hint={saved.updated_at ? `Saved ${formatTime(saved.updated_at)} UTC` : 'Never saved'} />
        <Stat
          label="Not saved yet"
          value={dirty ? `+${added} −${removed}` : 'None'}
          hint={dirty ? 'Save to apply them' : 'The enclave has this list'}
        />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card flush>
          <div className="grid gap-3 border-b px-(--card-spacing) pb-4">
            <div className="flex gap-2">
              <input
                ref={draftRef}
                aria-label="Add words"
                value={draft}
                disabled={preview}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    if (draft.trim()) add(draft)
                  }
                }}
                onPaste={e => {
                  const t = e.clipboardData.getData('text')
                  if (/[,\n;\t]/.test(t)) {
                    e.preventDefault()
                    add(t)
                  }
                }}
                placeholder="Add a name, company or project. Paste a list to add every line."
                className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm outline-none transition-[border-color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
              />
              <Button type="button" disabled={preview || !draft.trim()} onClick={() => add(draft)}>
                <PlusIcon /> Add
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-48 flex-1">
                <SearchIcon className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  aria-label="Search the list"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Search"
                  className="h-8 w-full rounded-md border bg-background pr-8 pl-8 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear the search"
                    onClick={() => setQuery('')}
                    className="absolute top-1/2 right-1.5 grid size-5 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:bg-muted"
                  >
                    <XIcon className="size-3" />
                  </button>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setOrder(o => (o === 'added' ? 'az' : o === 'az' ? 'za' : 'added'))}
                aria-label="Sort"
              >
                {order === 'za' ? <ArrowUpAZIcon /> : <ArrowDownAZIcon />}{' '}
                {order === 'added' ? 'As added' : order === 'az' ? 'A to Z' : 'Z to A'}
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={preview} onClick={() => file.current?.click()}>
                <FileUpIcon /> Import
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={!words.length} onClick={exportCsv}>
                <DownloadIcon /> Export
              </Button>
              <input
                ref={file}
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                hidden
                onChange={e => void importFile(e.target.files?.[0]).then(() => (e.target.value = ''))}
              />
            </div>
            {note && <p className="text-xs text-warn-foreground animate-in fade-in-0">{note}</p>}
          </div>

          {picked.length > 0 && (
            <div className="flex items-center gap-3 border-b bg-info/40 px-(--card-spacing) py-2 text-sm animate-in fade-in-0 slide-in-from-top-1">
              <span className="font-medium">{picked.length} selected</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setPicked([])}>
                Clear
              </Button>
              <Confirm
                title={`Remove ${picked.length} ${picked.length === 1 ? 'word' : 'words'}?`}
                body="They stay hidden until you save."
                action="Remove"
                onConfirm={() => remove(picked)}
              >
                <Button type="button" variant="ghost" size="sm" className="ml-auto text-destructive" disabled={preview}>
                  <Trash2Icon /> Remove
                </Button>
              </Confirm>
            </div>
          )}

          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
                <th className="w-10 py-2.5 pl-(--card-spacing)">
                  <input
                    type="checkbox"
                    aria-label="Select all shown"
                    className="size-4 accent-primary"
                    checked={allPicked}
                    disabled={!live.length || preview}
                    onChange={e => setPicked(e.target.checked ? live : [])}
                  />
                </th>
                <th className="py-2.5 font-normal">Word or name</th>
                <th className="hidden w-24 py-2.5 font-normal sm:table-cell">Length</th>
                <th className="w-28 py-2.5 font-normal">Status</th>
                <th className="w-24 py-2.5 pr-(--card-spacing)" />
              </tr>
            </thead>
            <tbody>
              {shown.map(r => (
                <tr
                  key={`${r.status}-${r.word}`}
                  className={cn(
                    'group border-b transition-colors last:border-0 hover:bg-muted/40 animate-in fade-in-0',
                    picked.includes(r.word) && 'bg-info/20',
                    r.status === 'removed' && 'text-muted-foreground',
                  )}
                >
                  <td className="py-2 pl-(--card-spacing)">
                    {r.status !== 'removed' && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.word}`}
                        className="size-4 accent-primary"
                        disabled={preview}
                        checked={picked.includes(r.word)}
                        onChange={e => setPicked(p => (e.target.checked ? [...p, r.word] : p.filter(x => x !== r.word)))}
                      />
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    {editing?.word === r.word ? (
                      <input
                        // biome-ignore lint/a11y/noAutofocus: the field opens on a click to edit it
                        autoFocus
                        aria-label={`Rename ${r.word}`}
                        value={editing.value}
                        onChange={e => setEditing({ word: r.word, value: e.target.value })}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            rename(r.word, editing.value)
                          } else if (e.key === 'Escape') setEditing(null)
                        }}
                        onBlur={() => rename(r.word, editing.value)}
                        className="h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
                      />
                    ) : (
                      <span className={cn('break-all', r.status === 'removed' && 'line-through')}>{r.word}</span>
                    )}
                  </td>
                  <td className="hidden py-2 text-xs text-muted-foreground tabular-nums sm:table-cell">{r.word.length}</td>
                  <td className="py-2">
                    <span className={cn('rounded px-1.5 py-0.5 text-[11px]', STATUS[r.status].className)}>{STATUS[r.status].label}</span>
                  </td>
                  <td className="py-2 pr-(--card-spacing) text-right">
                    {r.status === 'removed' ? (
                      <Button type="button" variant="ghost" size="sm" disabled={preview} onClick={() => restore(r.word)}>
                        <RotateCcwIcon /> Undo
                      </Button>
                    ) : (
                      <span className="inline-flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit ${r.word}`}
                          disabled={preview}
                          onClick={() => setEditing({ word: r.word, value: r.word })}
                        >
                          <PencilIcon />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove ${r.word}`}
                          className="hover:text-bad-foreground"
                          disabled={preview}
                          onClick={() => remove([r.word])}
                        >
                          <Trash2Icon />
                        </Button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length ? (
            <div className="grid place-items-center gap-3 px-6 py-14 text-center">
              <span className="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
                <LockIcon className="size-5" />
              </span>
              <div>
                <p className="text-sm font-medium">No words yet</p>
                <p className="max-w-sm text-sm text-muted-foreground">
                  Detection finds e-mails, numbers and keys. Add the names it cannot know: people, companies, projects, places.
                </p>
              </div>
              <Button type="button" variant="outline" disabled={preview} onClick={() => draftRef.current?.focus()}>
                <PlusIcon /> Add the first one
              </Button>
            </div>
          ) : (
            !shown.length && <p className="px-6 py-10 text-center text-sm text-muted-foreground">Nothing matches “{query}”.</p>
          )}
        </Card>

        <div className="grid gap-6">
          <Preview words={words} />
          <Card title="Where it applies">
            <ul className="grid gap-2 text-sm text-muted-foreground">
              <li>Every chat message and quick task, before the model sees it.</li>
              <li>Every call an agent makes for you, too.</li>
              <li>Sealed in the enclave for your account; only you read the list.</li>
            </ul>
          </Card>
        </div>
      </div>

      {save.error && (
        <Banner tone="bad" role="alert">
          {save.error}
        </Banner>
      )}
      <SaveBar
        dirty={dirty || save.pending}
        pending={save.pending}
        disabled={preview}
        label="Save list"
        note={`${added ? `${added} new` : ''}${added && removed ? ', ' : ''}${removed ? `${removed} removed` : ''}${!added && !removed ? 'Changed' : ''}`}
        onDiscard={() => {
          setWords(saved.terms)
          setPicked([])
          setEditing(null)
          setNote(null)
        }}
      />
    </form>
  )
}

export default function WordsPage() {
  const { call } = useSession()
  const { data, error, reload } = useLoad(useCallback(() => getTerms(call), [call]))
  const [saved, setSaved] = useState<SavedTerms | null>(null)
  useEffect(() => {
    if (data) setSaved(data)
  }, [data])
  return (
    <>
      <PageHeader label="Protect" title="Hidden words">
        Names and words the model must never see. The enclave swaps them for placeholders before a chat, a quick task or an agent call, and
        puts them back in the answer.
      </PageHeader>
      {error && (
        <Banner tone="bad" role="alert">
          {error}{' '}
          <button type="button" className="underline" onClick={() => void reload()}>
            Load it again
          </button>
        </Banner>
      )}
      {saved ? (
        <Editor key={saved.version} saved={saved} onSaved={setSaved} />
      ) : (
        !error && <p className="text-sm text-muted-foreground">Loading…</p>
      )}
    </>
  )
}
