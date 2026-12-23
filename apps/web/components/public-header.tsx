import Link from 'next/link'
import { ArrowLink, Wordmark } from '@/components/pieces'
import { cn } from '@/lib/utils'

const NAV = [
  ['#about', 'Who it is for'],
  ['#how', 'How it works'],
  ['#guards', 'Guards'],
  ['#features', 'Features'],
  ['#tour', 'Tour'],
  ['#limits', 'Limits'],
  ['/usage', 'Usage'],
  ['/docs', 'Docs'],
] as const

/**
 * Fixed header: logo left, nav capsule centre, call to action right. `data-tone` is switched by LandingFX to "light"
 * over white sections, which turns the logo and capsules cobalt.
 */
export function PublicHeader() {
  const capsule = 'rounded-[4px] bg-black/25 p-1 backdrop-blur-md transition-colors duration-300 group-data-[tone=light]/h:bg-cobalt'
  return (
    <header data-site-header data-tone="dark" className="group/h fixed inset-x-0 top-0 z-30">
      <div className="flex items-center justify-between gap-4 px-4 py-4 md:px-6 md:py-5">
        <Link
          href="/"
          aria-label="Thrue-Term home"
          className="shrink-0 text-white transition-colors duration-300 group-data-[tone=light]/h:text-cobalt"
        >
          <Wordmark />
        </Link>
        <nav aria-label="Main" className={cn('hidden items-center gap-1 text-[15px] text-white md:flex', capsule)}>
          {NAV.map(([href, label]) => (
            <a key={href} href={href} className="rounded-[3px] px-4 py-2 hover:bg-white/10">
              {label}
            </a>
          ))}
        </nav>
        <div className={capsule}>
          <ArrowLink href="/app" className="h-9 gap-4 text-[15px] md:gap-6 [&>span]:size-7">
            Open app
          </ArrowLink>
        </div>
      </div>
    </header>
  )
}
