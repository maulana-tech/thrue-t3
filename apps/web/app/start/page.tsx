import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { ArrowLink, Banner, Card } from '@/components/pieces'
import { PublicPage } from '@/components/public-page'

export const metadata: Metadata = { title: 'Getting started' }

const CLAIM = 'https://www.terminal3.io/claim-page'
const link = 'text-primary underline underline-offset-4'

const STEPS: { title: string; body: ReactNode }[] = [
  {
    title: 'Claim test credits',
    body: (
      <>
        <p>
          Open the{' '}
          <a href={CLAIM} target="_blank" rel="noreferrer" className={link}>
            Terminal 3 claim page
          </a>{' '}
          and sign in with your work e-mail. You get a developer key that already holds the credits. The credits are free and have no value
          outside the testnet.
        </p>
        <p>The key is shown once. Save it in a password manager before you leave the page.</p>
      </>
    ),
  },
  {
    title: 'Add that key to your browser wallet',
    body: (
      <>
        <p>
          The credits belong to the new key, not to a wallet you already have. In MetaMask, open the account list, choose to add an account,
          then import it with its private key.
        </p>
        <p>
          Use this account for testing only and never send money to it. Type the key into your wallet and nowhere else. Thrue-Term will
          never ask you for it.
        </p>
      </>
    ),
  },
  {
    title: 'Sign in',
    body: (
      <p>
        Choose the imported account in your wallet, open the app and sign one message. The first time, the app also asks T3N to let the
        gateway act for you. That permission lasts 90 days.
      </p>
    ),
  },
  {
    title: 'Try a guard',
    body: (
      <p>
        Start with Scan code: it needs no setup. For payments, write a policy first, because everything is refused until you do. Use
        invented data only.
      </p>
    ),
  },
]

const HELP = [
  [
    'It says I have too little credit',
    'A call needs 10,000 credits available, although it uses far fewer. Check that your wallet is set to the account you imported, not to your usual one.',
  ],
  [
    'No browser wallet found',
    'Install a wallet extension such as MetaMask, then reload the page. Phone browsers without a built-in wallet do not work.',
  ],
  ['The gateway is not deployed yet', 'We have not put the contract on the testnet yet. You can still look around with sample data.'],
] as const

export default function StartPage() {
  return (
    <PublicPage
      label="Getting started"
      title="From nothing to your first call"
      lead="You need a browser wallet and free test credits from Terminal 3. To look around first, open the app and choose sample data."
    >
      <ol className="grid gap-4">
        {STEPS.map((s, i) => (
          <li key={s.title}>
            <Card title={`${i + 1}. ${s.title}`}>
              <div className="grid max-w-2xl gap-3 text-sm leading-relaxed text-muted-foreground">{s.body}</div>
            </Card>
          </li>
        ))}
      </ol>
      <Banner tone="warn">This is a testnet prototype. Do not use real customer data.</Banner>
      <Card title="If something goes wrong">
        <dl className="grid max-w-2xl gap-5 text-sm">
          {HELP.map(([q, a]) => (
            <div key={q}>
              <dt className="font-medium">{q}</dt>
              <dd className="mt-1 leading-relaxed text-muted-foreground">{a}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <ArrowLink href="/app" tone="solid" className="justify-self-start">
        Open the app
      </ArrowLink>
    </PublicPage>
  )
}
