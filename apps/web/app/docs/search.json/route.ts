import { searchIndex } from '@/lib/docs-site/load'

// built with the site: every page and heading with its words
export const dynamic = 'force-static'

export function GET() {
  return Response.json(searchIndex())
}
