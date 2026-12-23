import { ArrowLeftIcon, ArrowRightIcon } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { type DocPage, fileOf, groupOf, hrefOf, neighbours, REPO, slugger } from '@/lib/docs-site/catalog'
import { markdownOf, tocOf } from '@/lib/docs-site/load'
import { DiagramBlock, isDiagram } from './diagrams'
import { Toc } from './toc'

const text = (n: ReactNode): string =>
  typeof n === 'string' || typeof n === 'number'
    ? String(n)
    : Array.isArray(n)
      ? n.map(text).join('')
      : n && typeof n === 'object' && 'props' in n
        ? text((n as { props: { children?: ReactNode } }).props.children)
        : ''

/** One docs page: where it sits, its title, its body, previous and next, and what is on it. */
export function Article({ page }: { page: DocPage }) {
  const md = markdownOf(page)
  const slug = slugger()
  const { previous, next } = neighbours(page.slug)
  const heading = (Tag: 'h2' | 'h3') =>
    function H({ children }: { children?: ReactNode }) {
      const id = slug(text(children))
      return (
        <Tag id={id} className="group scroll-mt-24">
          <a href={`#${id}`} className="no-underline">
            {children}
            <span className="ml-2 text-cobalt opacity-0 transition-opacity group-hover:opacity-100" aria-hidden>
              #
            </span>
          </a>
        </Tag>
      )
    }
  return (
    <div className="grid min-w-0 gap-10 xl:grid-cols-[minmax(0,1fr)_14rem]">
      <article className="min-w-0">
        <p className="font-mono text-[11px] tracking-[0.14em] text-cobalt uppercase">{groupOf(page)?.title}</p>
        <h1 className="mt-3 text-[clamp(2rem,4vw,2.9rem)] leading-[1.05] font-normal tracking-[-0.02em]">{page.title}</h1>
        <p className="mt-3 max-w-2xl text-[17px] leading-relaxed text-ink/70">{page.summary}</p>
        <div className="docs-prose mt-10">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            skipHtml
            components={{
              h2: heading('h2'),
              h3: heading('h3'),
              pre: ({ children }) => <>{children}</>,
              code: ({ className, children }) => {
                const lang = /language-(\w+)/.exec(className ?? '')?.[1]
                const src = String(children ?? '').replace(/\n$/, '')
                if (lang && isDiagram(lang)) return <DiagramBlock lang={lang} src={src} />
                if (!className && !src.includes('\n')) return <code>{children}</code>
                return (
                  <pre>
                    <code>{src}</code>
                  </pre>
                )
              },
              a: ({ href = '', children }) =>
                href.startsWith('/') ? (
                  <Link href={href as '/docs'}>{children}</Link>
                ) : href.startsWith('#') ? (
                  <a href={href}>{children}</a>
                ) : (
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {children}
                  </a>
                ),
              table: ({ children }) => (
                <div className="docs-table">
                  <table>{children}</table>
                </div>
              ),
              blockquote: ({ children }) => <aside className="docs-note">{children}</aside>,
            }}
          >
            {md}
          </ReactMarkdown>
        </div>
        <p className="mt-14 border-t border-ink/10 pt-5 text-[13px] text-ink/55">
          Source:{' '}
          <a
            className="underline-offset-2 hover:underline"
            href={`${REPO}/blob/main/apps/web/content/docs/${fileOf(page)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            apps/web/content/docs/{fileOf(page)}
          </a>
        </p>
        <nav aria-label="Previous and next" className="mt-6 grid gap-3 sm:grid-cols-2">
          {previous ? (
            <Link
              href={hrefOf(previous.slug) as '/docs'}
              className="grid gap-1 rounded-xl border border-ink/10 bg-white p-4 transition-colors hover:border-cobalt/40"
            >
              <span className="flex items-center gap-1 text-[12px] text-ink/55">
                <ArrowLeftIcon className="size-3" aria-hidden /> Previous
              </span>
              <span className="text-[15px] font-medium">{previous.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link
              href={hrefOf(next.slug) as '/docs'}
              className="grid gap-1 rounded-xl border border-ink/10 bg-white p-4 text-right transition-colors hover:border-cobalt/40"
            >
              <span className="flex items-center justify-end gap-1 text-[12px] text-ink/55">
                Next <ArrowRightIcon className="size-3" aria-hidden />
              </span>
              <span className="text-[15px] font-medium">{next.title}</span>
            </Link>
          )}
        </nav>
      </article>
      <aside className="hidden xl:block">
        <div className="sticky top-24 max-h-[calc(100svh-7rem)] overflow-y-auto">
          <Toc toc={tocOf(page)} />
        </div>
      </aside>
    </div>
  )
}
