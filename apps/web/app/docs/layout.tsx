import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { DocsHeader } from '@/components/docs-site/header'
import { DocsNav } from '@/components/docs-site/nav'
import './docs.css'

export const metadata: Metadata = {
  title: { default: 'Docs · Thrue-Term', template: '%s · Thrue-Term docs' },
  description: 'How Thrue-Term hides, checks and keeps your finance data, page by page.',
}

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="theme-light min-h-svh bg-[#fbfbfa] text-ink">
      <DocsHeader />
      <div className="mx-auto grid max-w-[90rem] lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="hidden border-r border-ink/10 lg:block">
          <div className="sticky top-16 max-h-[calc(100svh-4rem)] overflow-y-auto px-3 py-8">
            <DocsNav />
          </div>
        </aside>
        <main id="main-content" className="min-w-0 px-5 py-10 sm:px-10 lg:px-14 lg:py-14">
          {children}
        </main>
      </div>
    </div>
  )
}
