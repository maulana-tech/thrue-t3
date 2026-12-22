import type { Metadata } from 'next'
import { Pay } from './pay'

export const metadata: Metadata = { title: 'Pay', robots: { index: false } }

export default async function PayLinkPage(props: PageProps<'/l/[code]'>) {
  const { code } = await props.params
  return <Pay code={code} />
}
