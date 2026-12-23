'use client'
import { ArrowUpRightIcon, CornerDownLeftIcon, MenuIcon, SearchIcon, XIcon } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Dialog as D } from 'radix-ui'
import { useEffect, useMemo, useState } from 'react'
import { Mark } from '@/components/pieces'
import type { SearchEntry } from '@/lib/docs-site/load'
import { cn } from '@/lib/utils'
import { DocsNav } from './nav'

const norm = (s: string) => s.toLowerCase().replace(/[_`]/g, ' ')

/** Up to 160 characters of the text, around the first word found. */
function snippet(text: string, words: string[]) {
  const low = norm(text)
  const at = Math.max(
    0,
    ...words
      .map(w => low.indexOf(w))
      .filter(i => i >= 0)
      .slice(0, 1),
  )
  const start = Math.max(0, at - 60)
  return `${start ? '…' : ''}${text.slice(start, start + 160)}${start + 160 < text.length ? '…' : ''}`
}

function score(e: SearchEntry, words: string[]) {
  const head = norm(`${e.page} ${e.heading ?? ''}`)
  const body = norm(e.text)
  let s = 0
  for (const w of words) {
    if (head.includes(w)) s += 3
    else if (body.includes(w)) s += 1
    else return 0
  }
  return s + (e.heading ? 0 : 0.5)
}

function Search() {
  const [index, setIndex] = useState<SearchEntry[]>([])
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea'))) {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  useEffect(() => {
    if (!open || index.length) return
    fetch('/docs/search.json')
      .then(r => r.json())
      .then(setIndex)
      .catch(() => {})
  }, [open, index.length])
  const words = useMemo(() => norm(q).split(/\s+/).filter(Boolean), [q])
  const hits = useMemo(() => {
    if (!words.length) return index.filter(e => !e.heading).slice(0, 8)
    return index
      .map(e => ({ e, s: score(e, words) }))
      .filter(h => h.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 10)
      .map(h => h.e)
  }, [words, index])
  const go = (e?: SearchEntry) => {
    if (!e) return
    setOpen(false)
    setQ('')
    router.push(e.href as '/docs')
  }
  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Trigger className="flex h-9 w-full max-w-72 items-center gap-2 rounded-md border border-ink/10 bg-white px-3 text-[13px] text-ink/50 transition-colors hover:border-ink/25">
        <SearchIcon className="size-4" /> Search the docs
        <kbd className="ml-auto rounded border border-ink/10 px-1.5 font-mono text-[10px]">⌘K</kbd>
      </D.Trigger>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-ink/30 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <D.Content className="theme-light fixed top-[12vh] left-1/2 z-50 w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-xl border border-ink/10 bg-[#fbfbfa] text-ink shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
          <D.Title className="sr-only">Search the docs</D.Title>
          <div className="flex items-center gap-2 border-b border-ink/10 px-4">
            <SearchIcon className="size-4 text-ink/40" />
            <input
              // biome-ignore lint/a11y/noAutofocus: the dialog is the search field
              autoFocus
              value={q}
              onChange={e => {
                setQ(e.target.value)
                setAt(0)
              }}
              onKeyDown={e => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setAt(i => Math.min(i + 1, hits.length - 1))
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setAt(i => Math.max(i - 1, 0))
                } else if (e.key === 'Enter') go(hits[at])
              }}
              placeholder="Search, for example “approval” or “32 KiB”"
              aria-label="Search the docs"
              className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink/40"
            />
          </div>
          <ul className="max-h-[55vh] overflow-y-auto p-2">
            {hits.map((h, i) => (
              <li key={h.href}>
                <button
                  type="button"
                  onMouseEnter={() => setAt(i)}
                  onClick={() => go(h)}
                  className={cn('flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left', i === at && 'bg-cobalt/[0.07]')}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium">
                      {h.page}
                      {h.heading && <span className="text-ink/50"> › {h.heading}</span>}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-[12px] text-ink/60">{snippet(h.text, words)}</span>
                  </span>
                  {i === at && <CornerDownLeftIcon className="mt-1 size-3.5 text-cobalt" />}
                </button>
              </li>
            ))}
            {!hits.length && <li className="px-3 py-8 text-center text-[13px] text-ink/50">Nothing found for “{q}”.</li>}
          </ul>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

export function DocsHeader() {
  const [menu, setMenu] = useState(false)
  return (
    <header className="sticky top-0 z-40 border-b border-ink/10 bg-[#fbfbfa]/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[90rem] items-center gap-4 px-4 sm:px-6">
        <button
          type="button"
          className="-ml-1 rounded-md p-1.5 lg:hidden"
          onClick={() => setMenu(m => !m)}
          aria-label="Menu"
          aria-expanded={menu}
        >
          {menu ? <XIcon className="size-5" /> : <MenuIcon className="size-5" />}
        </button>
        <Link href="/" className="flex items-center gap-2.5">
          <Mark className="h-5 text-cobalt" />
          <span className="font-mono text-[13px] tracking-[0.12em]">THRUE-TERM</span>
        </Link>
        <Link href="/docs" className="rounded bg-cobalt/[0.08] px-2 py-0.5 font-mono text-[11px] tracking-wider text-cobalt uppercase">
          Docs
        </Link>
        <div className="ml-auto flex flex-1 items-center justify-end gap-3">
          <div className="hidden w-full max-w-72 sm:block">
            <Search />
          </div>
          <Link
            href="/app"
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-cobalt px-3 text-[13px] text-white transition-colors hover:bg-cobalt/90"
          >
            <span className="sm:hidden">App</span>
            <span className="hidden sm:inline">Open the app</span> <ArrowUpRightIcon className="size-3.5" />
          </Link>
        </div>
      </div>
      <div className={cn('max-h-[calc(100svh-4rem)] overflow-y-auto border-t border-ink/10 px-3 py-6 lg:hidden', !menu && 'hidden')}>
        <div className="mb-6 px-1 sm:hidden">
          <Search />
        </div>
        <DocsNav onNavigate={() => setMenu(false)} />
      </div>
    </header>
  )
}
