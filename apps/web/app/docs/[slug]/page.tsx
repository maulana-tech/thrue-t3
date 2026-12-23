import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Article } from '@/components/docs-site/article'
import { ALL_PAGES, pageFor } from '@/lib/docs-site/catalog'

// every page is built ahead of time from the catalog; anything else is a 404
export const dynamicParams = false

export function generateStaticParams() {
  return ALL_PAGES.filter(p => p.slug).map(p => ({ slug: p.slug }))
}

export async function generateMetadata(props: PageProps<'/docs/[slug]'>): Promise<Metadata> {
  const page = pageFor((await props.params).slug)
  return page ? { title: page.title, description: page.summary } : {}
}

export default async function DocPage(props: PageProps<'/docs/[slug]'>) {
  const page = pageFor((await props.params).slug)
  if (!page) notFound()
  return <Article page={page} />
}
