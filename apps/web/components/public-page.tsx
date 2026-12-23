import Link from 'next/link'
import type { ReactNode } from 'react'
import { ArrowLink, MonoLabel, PixelBand, Wordmark } from '@/components/pieces'

/** A public page next to the landing page: cobalt heading, then content on the app's own background. */
export function PublicPage({ label, title, lead, children }: { label: string; title: string; lead: string; children: ReactNode }) {
  return (
    <div className="min-h-svh bg-background">
      <header className="theme-light bg-cobalt text-white">
        <div className="flex items-center justify-between gap-4 px-4 py-4 md:px-6 md:py-5">
          <Link href="/" aria-label="Thrue-Term home">
            <Wordmark />
          </Link>
          <nav aria-label="Main" className="flex items-center gap-6 text-[15px]">
            <Link href="/docs/quickstart" className="hidden hover:underline sm:block">
              Getting started
            </Link>
            <Link href="/usage" className="hidden hover:underline sm:block">
              Usage
            </Link>
            <ArrowLink href="/app" className="h-9 gap-4 text-[15px] [&>span]:size-7">
              Open app
            </ArrowLink>
          </nav>
        </div>
        <div className="mx-auto max-w-5xl px-4 pt-16 pb-14 md:px-6 md:pt-24">
          <MonoLabel className="text-white/80">{label}</MonoLabel>
          <h1 className="mt-6 max-w-[44rem] text-[clamp(2.4rem,5vw,4.5rem)] leading-[1] tracking-[-0.015em]">{title}</h1>
          <p className="mt-6 max-w-[38rem] text-white/85">{lead}</p>
        </div>
        <PixelBand seed={7} rows={3} />
      </header>
      <main className="mx-auto grid max-w-5xl gap-6 px-4 py-12 md:px-6">{children}</main>
    </div>
  )
}
