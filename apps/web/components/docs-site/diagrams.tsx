import { ArrowRightIcon } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

// Diagrams written as text in the markdown and drawn when the site is built, so they are searchable and reviewed
// like any sentence.
//
//   ```flow       one step per line: `Title :: what happens`
//   ```sequence   `actors: A, B, C`, then `A -> B: call`, `B --> A: reply`, `note B: text`
//   ```cards      one card per line: `Title | text | /docs/page`

export const DIAGRAMS = ['flow', 'sequence', 'cards'] as const
export type Diagram = (typeof DIAGRAMS)[number]
export const isDiagram = (lang: string): lang is Diagram => (DIAGRAMS as readonly string[]).includes(lang)

const lines = (src: string) =>
  src
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#'))

/** `code` and **bold** in a label; nothing else. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('`') ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
          <code key={i}>{p.slice(1, -1)}</code>
        ) : p.startsWith('**') ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
          <strong key={i}>{p.slice(2, -2)}</strong>
        ) : (
          p
        ),
      )}
    </>
  )
}

function Flow({ src }: { src: string }) {
  const steps = lines(src).map(l => {
    const [title, detail = ''] = l.split('::').map(s => s.trim())
    return { title: title ?? '', detail }
  })
  return (
    <figure className="docs-diagram not-prose">
      <ol
        className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:[grid-template-columns:var(--cols)]"
        style={{
          ['--cols' as string]: `repeat(${steps.length % 3 === 0 && steps.length > 4 ? 3 : Math.min(steps.length, 5)}, minmax(0, 1fr))`,
        }}
      >
        {steps.map((s, i) => (
          <li key={s.title} className="relative flex flex-col rounded-lg border border-ink/10 bg-white p-4">
            <span className="font-mono text-[11px] text-cobalt">{String(i + 1).padStart(2, '0')}</span>
            <span className="mt-2 text-[15px] leading-snug font-medium">
              <Inline text={s.title} />
            </span>
            {s.detail && (
              <span className="mt-1.5 text-[13px] leading-relaxed text-ink/65">
                <Inline text={s.detail} />
              </span>
            )}
          </li>
        ))}
      </ol>
    </figure>
  )
}

type Msg = { kind: 'msg'; from: number; to: number; text: string; reply: boolean } | { kind: 'note'; at: number; text: string }

function Sequence({ src }: { src: string }) {
  const all = lines(src)
  const actors = (all.find(l => l.startsWith('actors:')) ?? 'actors:')
    .slice(7)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
  const idx = (name: string) => actors.indexOf(name.trim())
  const msgs: Msg[] = []
  for (const l of all) {
    if (l.startsWith('actors:')) continue
    const note = /^note ([^:]+):\s*(.+)$/.exec(l)
    if (note) {
      msgs.push({ kind: 'note', at: idx(note[1] ?? ''), text: note[2] ?? '' })
      continue
    }
    const m = /^(.+?)\s*(-->|->)\s*(.+?):\s*(.+)$/.exec(l)
    if (m) msgs.push({ kind: 'msg', from: idx(m[1] ?? ''), to: idx(m[3] ?? ''), reply: m[2] === '-->', text: m[4] ?? '' })
  }
  const cols = `repeat(${actors.length}, minmax(6.5rem, 1fr))`
  return (
    <figure className="docs-diagram not-prose overflow-x-auto">
      <div className="relative min-w-fit rounded-lg border border-ink/10 bg-white p-4">
        {/* lifelines */}
        <div className="pointer-events-none absolute inset-x-4 top-14 bottom-4 grid" style={{ gridTemplateColumns: cols }} aria-hidden>
          {actors.map(a => (
            <span key={a} className="mx-auto w-px bg-ink/10" />
          ))}
        </div>
        <div className="relative grid gap-x-2" style={{ gridTemplateColumns: cols }}>
          {actors.map(a => (
            <span key={a} className="mb-4 rounded-md bg-ink px-2 py-1.5 text-center text-[12px] font-medium text-white">
              {a}
            </span>
          ))}
          {msgs.map((m, i) => {
            if (m.kind === 'note')
              return (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows of one fixed diagram
                  key={i}
                  className="my-1 rounded-md border border-cobalt/20 bg-[#e8eef8] px-2 py-1 text-center text-[12px] text-cobalt"
                  style={{ gridColumn: `${m.at + 1} / span 1` }}
                >
                  <Inline text={m.text} />
                </span>
              )
            const left = Math.min(m.from, m.to)
            const right = Math.max(m.from, m.to)
            const back = m.to < m.from
            const self = m.from === m.to
            return (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: rows of one fixed diagram
                key={i}
                className="relative my-1 px-[calc(50%/var(--n))] text-center"
                style={{ gridColumn: `${left + 1} / ${right + 2}`, ['--n' as string]: right - left + 1 }}
              >
                <span className="block px-2 text-[12px] leading-snug text-ink/80">
                  <Inline text={m.text} />
                </span>
                {!self && (
                  <span className={`mt-1 flex items-center ${back ? 'flex-row-reverse' : ''}`} aria-hidden>
                    <span className={`h-px flex-1 ${m.reply ? 'border-t border-dashed border-ink/40' : 'bg-ink/60'}`} />
                    <ArrowRightIcon className={`-mx-1 size-3.5 text-ink/60 ${back ? 'rotate-180' : ''}`} />
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </figure>
  )
}

function Cards({ src }: { src: string }) {
  const cards = lines(src).map(l => {
    const [title = '', text = '', href = ''] = l.split('|').map(s => s.trim())
    return { title, text, href }
  })
  return (
    <div className="docs-diagram not-prose grid gap-3 sm:grid-cols-2">
      {cards.map(c => {
        const body: ReactNode = (
          <>
            <span className="flex items-center justify-between gap-2 text-[15px] font-medium">
              {c.title}
              {c.href && (
                <ArrowRightIcon className="size-4 text-ink/40 transition-transform group-hover:translate-x-0.5 group-hover:text-cobalt" />
              )}
            </span>
            <span className="mt-1 block text-[13px] leading-relaxed text-ink/65">
              <Inline text={c.text} />
            </span>
          </>
        )
        return c.href ? (
          <Link
            key={c.title}
            href={c.href as '/docs'}
            className="group block rounded-lg border border-ink/10 bg-white p-4 transition-colors hover:border-cobalt/40"
          >
            {body}
          </Link>
        ) : (
          <div key={c.title} className="rounded-lg border border-ink/10 bg-white p-4">
            {body}
          </div>
        )
      })}
    </div>
  )
}

export function DiagramBlock({ lang, src }: { lang: Diagram; src: string }) {
  if (lang === 'flow') return <Flow src={src} />
  if (lang === 'sequence') return <Sequence src={src} />
  return <Cards src={src} />
}
