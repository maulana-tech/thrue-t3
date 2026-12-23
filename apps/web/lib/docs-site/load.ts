import 'server-only'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { ALL_PAGES, type DocPage, fileOf, hrefOf, slugger } from './catalog'

export type TocEntry = { id: string; text: string; depth: 2 | 3 }
export type SearchEntry = { href: string; page: string; heading: string | null; text: string }

const DIR = path.join(process.cwd(), 'content/docs')

/** The page's markdown, without its `# ` title: the title comes from the catalog. */
export function markdownOf(page: DocPage) {
  return readFileSync(path.join(DIR, fileOf(page)), 'utf8').replace(/^# .*\n+/, '')
}

const plain = (s: string) =>
  s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_>#|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Headings outside code fences, in order, with the ids the page gives them. */
function headings(md: string) {
  const slug = slugger()
  const out: (TocEntry & { at: number })[] = []
  let fence = false
  let at = 0
  for (const line of md.split('\n')) {
    if (line.startsWith('```')) fence = !fence
    const m = !fence && /^(##|###) (.+)$/.exec(line)
    if (m) out.push({ depth: m[1] === '##' ? 2 : 3, text: m[2].replace(/[`*]/g, ''), id: slug(m[2]), at })
    at += line.length + 1
  }
  return out
}

export const tocOf = (page: DocPage): TocEntry[] => headings(markdownOf(page)).map(({ at: _, ...t }) => t)

/** Per page and heading, its words, for search. Built when the site is built. */
export function searchIndex(): SearchEntry[] {
  return ALL_PAGES.flatMap(page => {
    const md = markdownOf(page)
    const hs = headings(md)
    const href = hrefOf(page.slug)
    const intro = md.slice(0, hs[0]?.at ?? md.length)
    return [
      { href, page: page.title, heading: null, text: `${page.summary} ${plain(intro)}` },
      ...hs.map((h, i) => ({
        href: `${href}#${h.id}`,
        page: page.title,
        heading: h.text,
        text: plain(md.slice(h.at, hs[i + 1]?.at ?? md.length)),
      })),
    ]
  })
}
