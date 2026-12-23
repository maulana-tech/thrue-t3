import type { Metadata } from 'next'
import { ProofView } from './proof'

export const metadata: Metadata = { title: 'Proof', robots: { index: false } }

export default async function ProofPage(props: PageProps<'/id/[proof]'>) {
  const { proof } = await props.params
  return <ProofView id={proof} />
}
