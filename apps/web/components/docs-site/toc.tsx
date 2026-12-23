'use client'
import { useEffect, useState } from 'react'
import type { TocEntry } from '@/lib/docs-site/load'
import { cn } from '@/lib/utils'

/** "On this page", with the heading in view marked. */
export function Toc({ toc }: { toc: TocEntry[] }) {
  const [current, setCurrent] = useState<string | null>(toc[0]?.id ?? null)
  useEffect(() => {
    const hs = toc.map(t => document.getElementById(t.id)).filter((h): h is HTMLElement => !!h)
    if (!hs.length) return
    const o = new IntersectionObserver(
      es => {
        const v = es.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (v[0]) setCurrent(v[0].target.id)
      },
      { rootMargin: '-80px 0px -70% 0px' },
    )
    for (const h of hs) o.observe(h)
    return () => o.disconnect()
  }, [toc])
  if (toc.length < 2) return null
  return (
    <nav aria-label="On this page" className="grid gap-2 text-[13px]">
      <p className="font-mono text-[11px] tracking-[0.14em] text-ink/55 uppercase">On this page</p>
      <ul className="grid gap-1.5 border-l border-ink/10">
        {toc.map(t => (
          <li key={t.id}>
            <a
              href={`#${t.id}`}
              className={cn(
                '-ml-px block border-l py-0.5 transition-colors',
                t.depth === 3 ? 'pl-6' : 'pl-3',
                current === t.id ? 'border-cobalt text-cobalt' : 'border-transparent text-ink/60 hover:text-ink',
              )}
            >
              {t.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
