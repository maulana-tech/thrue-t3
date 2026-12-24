// The docs, in order. One list decides the sidebar, the routes, previous and next, and the search index.
// Each page is one markdown file in content/docs, named after its slug ("" is introduction.md).

export type DocPage = { slug: string; title: string; summary: string }
export type DocGroup = { title: string; pages: DocPage[] }

export const DOCS: DocGroup[] = [
  {
    title: 'Getting started',
    pages: [
      { slug: '', title: 'Introduction', summary: 'What Thrue-T3 is, and what it promises and does not.' },
      { slug: 'quickstart', title: 'Quickstart', summary: 'From nothing to your first private question, in five minutes.' },
      {
        slug: 'concepts',
        title: 'Core concepts',
        summary: 'The enclave, the contract, your account, placeholders, agents and the history.',
      },
      {
        slug: 'own-wallet',
        title: 'Your own T3N wallet',
        summary: 'Claim free test credits, and sign in with a wallet that pays for its own calls.',
      },
    ],
  },
  {
    title: 'Ask AI',
    pages: [
      {
        slug: 'chat',
        title: 'Chat and quick tasks',
        summary: 'How a question is hidden, asked and restored, and what each kind of text hides.',
      },
      { slug: 'documents', title: 'Documents', summary: 'Keep PDF, Word and text files sealed, and use them in a task or a chat.' },
      {
        slug: 'hidden-words',
        title: 'Hidden words',
        summary: 'Names detection cannot guess: list them once and they are hidden everywhere.',
      },
    ],
  },
  {
    title: 'Pay',
    pages: [
      {
        slug: 'payment-rules',
        title: 'Payment rules',
        summary: 'Allowlist, limits, per counterparty and per agent caps, and the emergency stop.',
      },
      {
        slug: 'payments',
        title: 'Payments and payroll',
        summary: 'Check a payment or a pay run, approve what waits, and record the transfer.',
      },
      { slug: 'schedules', title: 'Scheduled payments', summary: 'Payments that repeat, checked against your rules every time they run.' },
      { slug: 'cards', title: 'Cards', summary: 'Company cards with budgets and limits, paid from a card account and settled on chain.' },
    ],
  },
  {
    title: 'Get paid',
    pages: [
      { slug: 'invoices', title: 'Invoices', summary: 'Items, totals and due dates, paid once and read from the chain.' },
      { slug: 'payment-links', title: 'Payment links', summary: 'A page anyone can pay, with a fixed amount or a range.' },
    ],
  },
  {
    title: 'Protect',
    pages: [
      { slug: 'scan', title: 'Scan code', summary: 'Find leaked keys, personal data and risky payment code, without a model.' },
      {
        slug: 'scan-your-project',
        title: 'Scan your T3 project',
        summary: 'One command with your T3N key: leaked keys and payment risks, before you push.',
      },
      {
        slug: 'watchdog',
        title: 'Watchdog (coming soon)',
        summary: 'Alerts from the enclave, the system and its logs, for you or your SOC.',
      },
    ],
  },
  {
    title: 'Account',
    pages: [
      { slug: 'identity', title: 'Identity and proofs', summary: 'A sealed profile, wallets you prove, and proofs of one fact at a time.' },
      { slug: 'agents', title: 'Agents', summary: 'Let an agent ask, pay within limits or run schedules, for a set number of days.' },
    ],
  },
  {
    title: 'Reference',
    pages: [
      { slug: 'security', title: 'Who sees what', summary: 'Every party, what it can see, and what we cannot promise.' },
      { slug: 'functions', title: 'Contract functions', summary: 'Every function, who may call it, and its limits.' },
      { slug: 'errors', title: 'Errors and limits', summary: 'Every reason code the contract returns, and what to do about it.' },
      {
        slug: 'self-hosting',
        title: 'Run your own',
        summary: 'Deploy the contract, the web app on Vercel and the scheduler on Cloudflare.',
      },
    ],
  },
]

export const ALL_PAGES = DOCS.flatMap(g => g.pages)
export const hrefOf = (slug: string) => (slug ? `/docs/${slug}` : '/docs')
export const pageFor = (slug: string) => ALL_PAGES.find(p => p.slug === slug)
export const groupOf = (page: DocPage) => DOCS.find(g => g.pages.includes(page))
export const fileOf = (page: DocPage) => `${page.slug || 'introduction'}.md`
export const REPO = 'https://github.com/maulana-tech/thrue-t3'

export function neighbours(slug: string) {
  const i = ALL_PAGES.findIndex(p => p.slug === slug)
  return { previous: i > 0 ? ALL_PAGES[i - 1] : undefined, next: i >= 0 ? ALL_PAGES[i + 1] : undefined }
}

/** Heading text to an anchor id; `seen` keeps two equal headings apart. */
export function slugger() {
  const seen = new Map<string, number>()
  return (text: string) => {
    const base =
      text
        .toLowerCase()
        .replace(/[`*_]/g, '')
        .replace(/[^a-z0-9\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-') || 'section'
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return n ? `${base}-${n}` : base
  }
}
