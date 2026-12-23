import { Article } from '@/components/docs-site/article'
import { pageFor } from '@/lib/docs-site/catalog'

export default function DocsHome() {
  return <Article page={pageFor('')!} />
}
