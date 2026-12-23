'use client'
import {
  ClipboardPasteIcon,
  CopyIcon,
  FileCode2Icon,
  FileIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  LoaderIcon,
  MessageSquareLockIcon,
  MessagesSquareIcon,
  PlusIcon,
  SaveIcon,
  SearchIcon,
  Trash2Icon,
  UploadIcon,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type DragEvent, type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useLoad } from '@/components/form'
import { Banner, PageHeader, Stat } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/ui/confirm'
import { toast } from '@/components/ui/toast'
import {
  bytesOf,
  type DocMeta,
  deleteDoc,
  fit,
  getDoc,
  kib,
  listDocs,
  MAX_BYTES,
  putDoc,
  readFile,
  SOURCE_LABEL,
  type Source,
  USE_DOC,
} from '@/lib/docs'
import { errorText, formatTime } from '@/lib/text'
import { cn } from '@/lib/utils'

const ICON: Record<Source, typeof FileIcon> = {
  paste: ClipboardPasteIcon,
  text: FileTextIcon,
  markdown: FileTextIcon,
  csv: FileSpreadsheetIcon,
  json: FileCode2Icon,
  code: FileCode2Icon,
  pdf: FileIcon,
  docx: FileTextIcon,
}
const TINT: Record<Source, string> = {
  paste: 'bg-muted text-muted-foreground',
  text: 'bg-info text-info-foreground',
  markdown: 'bg-info text-info-foreground',
  csv: 'bg-ok text-ok-foreground',
  json: 'bg-warn text-warn-foreground',
  code: 'bg-warn text-warn-foreground',
  pdf: 'bg-bad text-bad-foreground',
  docx: 'bg-info text-info-foreground',
}

type Open = { meta: DocMeta | null; name: string; text: string; source: Source; saved: { name: string; text: string } }

/** The open document: its name and text, saved as a new version of it. */
function Viewer({
  open,
  onChange,
  onSaved,
  onDeleted,
}: {
  open: Open
  onChange: (o: Open) => void
  onSaved: (m: DocMeta) => void
  onDeleted: (id: string) => void
}) {
  const { call, preview } = useSession()
  const router = useRouter()
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const size = bytesOf(open.text)
  const dirty = open.name !== open.saved.name || open.text !== open.saved.text
  const over = size > MAX_BYTES
  const save = async (e?: FormEvent) => {
    e?.preventDefault()
    setBusy('save')
    setError(null)
    try {
      const { doc } = await putDoc(call, {
        ...(open.meta ? { id: open.meta.id, base_version: open.meta.version } : {}),
        name: open.name.trim() || 'Untitled',
        source: open.source,
        text: open.text,
      })
      onChange({ ...open, meta: doc, name: doc.name, saved: { name: doc.name, text: open.text } })
      onSaved(doc)
      toast.ok(open.meta ? 'Document saved' : 'Document added', `${doc.name}, version ${doc.version}`)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(null)
    }
  }
  const remove = async () => {
    if (!open.meta) return
    setBusy('delete')
    try {
      await deleteDoc(call, open.meta.id)
      toast.info('Document deleted', open.meta.name)
      onDeleted(open.meta.id)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(null)
    }
  }
  const use = (where: '/app/ask' | '/app/chat') => {
    if (!open.meta) return
    sessionStorage.setItem(USE_DOC, open.meta.id)
    router.push(where)
  }
  const Icon = ICON[open.source]
  return (
    <form onSubmit={save} className="flex min-h-[32rem] flex-col rounded-xl border bg-card shadow-xs animate-in fade-in-0 duration-200">
      <div className="flex items-center gap-3 border-b px-4 py-3">
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', TINT[open.source])}>
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <input
            aria-label="Document name"
            value={open.name}
            maxLength={120}
            readOnly={preview}
            onChange={e => onChange({ ...open, name: e.target.value })}
            placeholder="Untitled"
            className="w-full truncate rounded bg-transparent text-base font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          />
          <p className="text-xs text-muted-foreground">
            {SOURCE_LABEL[open.source]}
            {open.meta ? ` · version ${open.meta.version} · saved ${formatTime(open.meta.updated_at)} UTC` : ' · not saved yet'}
          </p>
        </div>
        {open.meta && (
          <Confirm
            title={`Delete ${open.meta.name}?`}
            body="Its text is removed from the enclave. Tasks and chats that used it keep their own copy."
            action="Delete"
            onConfirm={() => void remove()}
          >
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Delete the document"
              className="text-muted-foreground hover:text-bad-foreground"
              disabled={preview || !!busy}
            >
              <Trash2Icon />
            </Button>
          </Confirm>
        )}
      </div>
      <textarea
        aria-label="Document text"
        value={open.text}
        readOnly={preview}
        spellCheck={false}
        onChange={e => onChange({ ...open, text: e.target.value })}
        placeholder="Paste or write the text here."
        className={cn(
          'min-h-80 flex-1 resize-none bg-transparent px-4 py-3 text-sm leading-relaxed outline-none',
          (open.source === 'code' || open.source === 'json' || open.source === 'csv') && 'font-mono text-xs',
        )}
      />
      {error && (
        <Banner tone="bad" role="alert" className="mx-4 mb-3">
          {error}
        </Banner>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
        <span className={cn('mr-auto font-mono text-xs tabular-nums', over ? 'text-bad-foreground' : 'text-muted-foreground')}>
          {kib(size)} / 32 KiB
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!open.text}
          onClick={() => navigator.clipboard.writeText(open.text).then(() => toast.ok('Text copied'))}
        >
          <CopyIcon /> Copy
        </Button>
        {open.meta && !dirty && (
          <>
            <Button type="button" variant="outline" size="sm" onClick={() => use('/app/ask')}>
              <MessageSquareLockIcon /> Use in a quick task
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => use('/app/chat')}>
              <MessagesSquareIcon /> Ask about it in chat
            </Button>
          </>
        )}
        {(dirty || !open.meta) && (
          <Button
            type="submit"
            size="sm"
            className="animate-in fade-in-0 zoom-in-95"
            disabled={preview || !!busy || over || !open.text.trim()}
          >
            {busy === 'save' ? <LoaderIcon className="animate-spin" /> : <SaveIcon />} {open.meta ? 'Save changes' : 'Save document'}
          </Button>
        )}
      </div>
    </form>
  )
}

export default function DocumentsPage() {
  const { call, preview } = useSession()
  const { data, error, reload } = useLoad(useCallback(() => listDocs(call), [call]))
  const [docs, setDocs] = useState<DocMeta[]>([])
  const [open, setOpen] = useState<Open | null>(null)
  const [loading, setLoading] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [over, setOver] = useState(false)
  const [uploading, setUploading] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (data) setDocs(data.docs)
  }, [data])

  const used = docs.reduce((n, d) => n + d.bytes, 0)
  const max = data?.max_docs ?? 50
  const shown = docs.filter(d => !query || d.name.toLowerCase().includes(query.toLowerCase()))
  const dirty = !!open && (open.name !== open.saved.name || open.text !== open.saved.text)

  const select = async (d: DocMeta) => {
    if (open?.meta?.id === d.id) return
    if (dirty && !window.confirm('Leave this document without saving it?')) return
    setLoading(d.id)
    try {
      const r = await getDoc(call, d.id)
      setOpen({ meta: r.doc, name: r.doc.name, text: r.text, source: r.doc.source, saved: { name: r.doc.name, text: r.text } })
    } catch (e) {
      toast.bad('Could not open it', errorText(e))
    } finally {
      setLoading(null)
    }
  }
  const blank = () => {
    if (dirty && !window.confirm('Leave this document without saving it?')) return
    setOpen({ meta: null, name: '', text: '', source: 'paste', saved: { name: '', text: '' } })
  }
  const upload = async (files: Iterable<File>) => {
    let added = 0
    let last: Open | null = null
    for (const f of files) {
      if (docs.length + added >= max) {
        toast.bad('No room left', `${max} documents at most. Delete one first.`)
        break
      }
      setUploading(f.name)
      try {
        const read = await readFile(f)
        const { text, cut } = fit(read.text)
        const { doc } = await putDoc(call, { name: read.name, source: read.source, text })
        setDocs(ds => [doc, ...ds])
        last = { meta: doc, name: doc.name, text, source: doc.source, saved: { name: doc.name, text } }
        added++
        if (cut) toast.info(`${doc.name} was cut to 32 KiB`, 'A document holds at most 32 KiB of text. The rest was left out.')
      } catch (e) {
        toast.bad('Not added', errorText(e))
      }
    }
    setUploading(null)
    if (last) setOpen(last)
    if (added) toast.ok(`${added} ${added === 1 ? 'document' : 'documents'} added`, 'Only the text is kept, sealed in the enclave.')
  }
  const drop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    if (!preview) void upload(e.dataTransfer.files)
  }

  return (
    <>
      <PageHeader
        label="Ask AI"
        title="Documents"
        actions={
          <>
            <Button variant="outline" onClick={blank} disabled={preview}>
              <PlusIcon /> New
            </Button>
            <Button onClick={() => file.current?.click()} disabled={preview || !!uploading}>
              {uploading ? <LoaderIcon className="animate-spin" /> : <UploadIcon />} Upload
            </Button>
          </>
        }
      >
        Texts you use again: contracts, invoices, payroll files, notes. Sealed in the enclave for your account; only you read them, an agent
        never.
      </PageHeader>
      <input
        ref={file}
        type="file"
        multiple
        hidden
        accept=".pdf,.docx,.txt,.md,.csv,.tsv,.json,.log,.eml,text/*"
        onChange={e => {
          if (e.target.files) void upload([...e.target.files])
          e.target.value = ''
        }}
      />
      {error && (
        <Banner tone="bad" role="alert">
          {error}{' '}
          <button type="button" className="underline" onClick={() => void reload()}>
            Load again
          </button>
        </Banner>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Documents" value={`${docs.length} / ${max}`} icon={<FileTextIcon />} hint={`${max - docs.length} free`} />
        <Stat label="Text kept" value={kib(used)} hint="Up to 32 KiB each" />
        <Stat label="Files read" value="PDF · Word · text" hint="Read in this browser; the file itself is not kept" />
      </div>

      {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop zone; Upload does the same */}
      <div
        onDragOver={e => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={e => e.currentTarget === e.target && setOver(false)}
        onDrop={drop}
        className={cn(
          'relative grid items-start gap-6 rounded-2xl transition-[box-shadow] lg:grid-cols-[20rem_minmax(0,1fr)]',
          over && 'ring-2 ring-primary ring-offset-4 ring-offset-background',
        )}
      >
        {over && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-2xl bg-background/80 backdrop-blur-xs animate-in fade-in-0">
            <p className="flex items-center gap-2 text-sm font-medium">
              <UploadIcon className="size-4 text-primary" /> Drop to add as documents
            </p>
          </div>
        )}
        <div className="grid gap-2 lg:sticky lg:top-20">
          <div className="relative">
            <SearchIcon className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              aria-label="Search documents"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search documents"
              className="h-9 w-full rounded-lg border bg-card pr-3 pl-9 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
            />
          </div>
          <ul className="grid max-h-[36rem] gap-1 overflow-y-auto rounded-xl border bg-card p-1.5" aria-label="Documents">
            {shown.map(d => {
              const Icon = ICON[d.source]
              const on = open?.meta?.id === d.id
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => void select(d)}
                    aria-current={on}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors animate-in fade-in-0',
                      on ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
                    )}
                  >
                    <span
                      className={cn('grid size-8 shrink-0 place-items-center rounded-md', on ? 'bg-primary-foreground/15' : TINT[d.source])}
                    >
                      {loading === d.id ? <LoaderIcon className="size-4 animate-spin" /> : <Icon className="size-4" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{d.name}</span>
                      <span className={cn('block text-xs', on ? 'text-primary-foreground/75' : 'text-muted-foreground')}>
                        {SOURCE_LABEL[d.source]} · {kib(d.bytes)}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
            {uploading && (
              <li className="flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-muted-foreground animate-in fade-in-0">
                <LoaderIcon className="size-4 animate-spin" /> Reading {uploading}…
              </li>
            )}
            {data && !docs.length && !uploading && (
              <li className="px-3 py-8 text-center text-sm text-muted-foreground">No documents yet.</li>
            )}
            {data && docs.length > 0 && !shown.length && (
              <li className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing matches.</li>
            )}
            {!data && !error && <li className="px-3 py-8 text-center text-sm text-muted-foreground">Loading…</li>}
          </ul>
        </div>

        {open ? (
          <Viewer
            key={open.meta?.id ?? 'new'}
            open={open}
            onChange={setOpen}
            onSaved={m => setDocs(ds => [m, ...ds.filter(d => d.id !== m.id)])}
            onDeleted={id => {
              setDocs(ds => ds.filter(d => d.id !== id))
              setOpen(null)
            }}
          />
        ) : (
          <div className="grid min-h-[32rem] place-items-center rounded-xl border-2 border-dashed p-8 text-center">
            <div className="grid max-w-sm justify-items-center gap-3">
              <span className="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
                <UploadIcon className="size-5" />
              </span>
              <p className="text-sm font-medium">{docs.length ? 'Open a document, or add another' : 'Add your first document'}</p>
              <p className="text-sm text-muted-foreground">
                Drop PDF, Word or text files here, or paste a text. Only the text is kept, at most 32 KiB each, and you can use it in a
                quick task or a chat.
              </p>
              <div className="flex gap-2">
                <Button variant="outline" onClick={blank} disabled={preview}>
                  <ClipboardPasteIcon /> Paste a text
                </Button>
                <Button onClick={() => file.current?.click()} disabled={preview || !!uploading}>
                  <UploadIcon /> Upload files
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
