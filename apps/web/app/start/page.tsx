import { permanentRedirect } from 'next/navigation'

// Getting started moved into the docs.
export default function StartPage() {
  permanentRedirect('/docs/quickstart')
}
