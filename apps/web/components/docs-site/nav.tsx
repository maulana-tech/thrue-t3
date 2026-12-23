'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { DOCS, hrefOf } from '@/lib/docs-site/catalog'
import { cn } from '@/lib/utils'

/** Every group and page, the current one marked. */
export function DocsNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname()
  return (
    <nav aria-label="Documentation" className="grid gap-7 text-[14px]">
      {DOCS.map(g => (
        <div key={g.title} className="grid gap-1.5">
          <p className="px-3 font-mono text-[11px] tracking-[0.14em] text-ink/50 uppercase">{g.title}</p>
          <ul className="grid gap-0.5">
            {g.pages.map(p => {
              const href = hrefOf(p.slug)
              const on = pathname === href
              return (
                <li key={p.slug}>
                  <Link
                    href={href as '/docs'}
                    onClick={onNavigate}
                    aria-current={on ? 'page' : undefined}
                    className={cn(
                      'block rounded-md px-3 py-1.5 transition-colors',
                      on ? 'bg-cobalt/[0.08] font-medium text-cobalt' : 'text-ink/70 hover:bg-ink/[0.04] hover:text-ink',
                    )}
                  >
                    {p.title}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}
