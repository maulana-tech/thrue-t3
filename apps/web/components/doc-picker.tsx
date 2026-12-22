'use client'
import { FileTextIcon, LoaderIcon, SearchIcon } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useSession } from '@/components/session'
import { Dialog } from '@/components/ui/dialog'
import { type DocMeta, getDoc, kib, listDocs, SOURCE_LABEL } from '@/lib/docs'
import { errorText, formatTime } from '@/lib/text'
import { cn } from '@/lib/utils'

/** Picks one of the person's saved documents and reads its text from the enclave. */
export function DocPicker({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  onPick: (doc: DocMeta, text: string) => void
}) {
  const { call } = useSession()
  const [docs, setDocs] = useState<DocMeta[] | null>(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setError(null)
    listDocs(call)
      .then(r => setDocs(r.docs))
      .catch(e => setError(errorText(e)))
  }, [open, call])
  const pick = async (d: DocMeta) => {
    setBusy(d.id)
    try {
      const r = await getDoc(call, d.id)
      onPick(r.doc, r.text)
      onOpenChange(false)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(null)
    }
  }
  const shown = (docs ?? []).filter(d => !query || d.name.toLowerCase().includes(query.toLowerCase()))
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Use a document"
      description="Its text is read from the enclave into this page. It is hidden like anything you type."
    >
      <div className="grid gap-3">
        <div className="relative">
          <SearchIcon className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            aria-label="Search documents"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search"
            className="h-9 w-full rounded-lg border bg-background pr-3 pl-9 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
          />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <ul className="grid max-h-80 gap-1 overflow-y-auto">
          {shown.map(d => (
            <li key={d.id}>
              <button
                type="button"
                disabled={!!busy}
                onClick={() => void pick(d)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-muted disabled:opacity-60',
                  busy === d.id && 'bg-muted',
                )}
              >
                {busy === d.id ? (
                  <LoaderIcon className="size-4 animate-spin text-primary" />
                ) : (
                  <FileTextIcon className="size-4 text-primary" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{d.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {SOURCE_LABEL[d.source]} · {kib(d.bytes)} · {formatTime(d.updated_at)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {docs && !docs.length && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No documents yet.{' '}
            <Link href="/app/documents" className="text-primary underline-offset-4 hover:underline">
              Add one
            </Link>
          </p>
        )}
        {!docs && !error && <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>}
      </div>
    </Dialog>
  )
}
