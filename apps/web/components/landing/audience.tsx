import { BotIcon, FileWarningIcon, KeyRoundIcon, MailWarningIcon } from 'lucide-react'
import Link from 'next/link'

// Who Thrue-Term is for, by how much a company has to protect. Claims stay qualitative: no figures we cannot source.

const THREATS = [
  {
    icon: MailWarningIcon,
    title: 'Data pasted into AI tools',
    body: 'Invoices, payroll and client e-mails go into chat assistants every day, account numbers and all.',
    guard: 'ai-guard hides them first',
  },
  {
    icon: FileWarningIcon,
    title: 'Payment fraud',
    body: 'A changed bank detail on an invoice, an urgent request from a “director”, a payment split to slip under a limit.',
    guard: 'ops-guard decides every payment',
  },
  {
    icon: KeyRoundIcon,
    title: 'Keys left in code',
    body: 'A private key or an API token committed once is enough to drain a wallet or an account.',
    guard: 'sec-guard finds them before you share',
  },
  {
    icon: BotIcon,
    title: 'Agents trusted too far',
    body: 'An AI agent with a payment tool and no limits will do what it is told, by anyone who can tell it.',
    guard: 'agents ask, you approve',
  },
] as const

const LEVELS = [
  {
    level: 'Low',
    who: 'Small teams',
    examples: 'Startups, agencies, studios, freelancers who bill clients',
    need: 'Use AI on client work without leaking it, and get paid without a back office.',
    uses: [
      'Private chat and quick tasks',
      'Hidden words for client names',
      'Invoices and payment links',
      'Sign in with any wallet, no setup',
    ],
    start: { href: '/app', label: 'Start with sample data' },
  },
  {
    level: 'Medium',
    who: 'Growing finance teams',
    examples: 'Companies with a finance or ops team, payroll and vendors to pay',
    need: 'Rules that hold when more people, more payments and the first agents arrive.',
    uses: ['Payment rules, limits and approvals', 'Payroll runs and scheduled payments', 'Agents with their own caps', 'Code scans in CI'],
    start: { href: '/docs/payment-rules', label: 'Read about payment rules' },
  },
  {
    level: 'High',
    who: 'Regulated and enterprise',
    examples: 'Fintech, treasury, payment providers, firms with a security team',
    need: 'Proof of who sees what, your own keys and model, and a trail your SOC can watch.',
    uses: [
      'Your own T3N wallet, or run your own',
      'Bring your own model provider',
      'Audit trail without the content',
      'Proofs for counterparties, Watchdog for the SOC (soon)',
    ],
    start: { href: '/docs/security', label: 'Read who sees what' },
  },
] as const

export function Audience() {
  return (
    <section id="about" data-tone="light" className="scroll-mt-20 bg-white px-4 pt-[14vh] pb-[16vh] text-ink md:px-6">
      <div className="grid gap-10 md:grid-cols-12">
        <div className="md:col-span-7">
          <p className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.14em] text-cobalt uppercase">
            <span className="size-1.5 bg-cobalt" aria-hidden />
            What it is, and who it is for
          </p>
          <h2 data-split className="mt-8 text-[clamp(2.4rem,5vw,6rem)] leading-[1] font-normal tracking-[-0.015em]">
            Your financial data is what attackers want.
          </h2>
        </div>
        <div className="grid content-end gap-5 text-[clamp(1rem,1vw,1.2rem)] leading-[1.4] text-ink/80 md:col-span-5">
          <p data-fade>
            Cyberattacks keep growing, and finance is where they pay off: account numbers, payroll, invoices, wallet keys. Every new AI tool
            and every new agent is one more place for that data to leak.
          </p>
          <p data-fade>
            <strong className="font-medium text-ink">Thrue-Term is a private layer between your team, AI and money.</strong> It runs in a
            confidential enclave, so the data stays sealed even from the people who run the servers, and the rules are kept by code, not by
            trust.
          </p>
        </div>
      </div>

      <ul data-stagger className="mt-16 grid gap-px overflow-hidden rounded-[4px] bg-ink/10 sm:grid-cols-2 lg:grid-cols-4">
        {THREATS.map(t => (
          <li key={t.title} className="flex flex-col bg-white p-6">
            <t.icon className="size-5 text-cobalt" aria-hidden />
            <p className="mt-6 text-[clamp(1.1rem,1.3vw,1.4rem)] leading-tight">{t.title}</p>
            <p className="mt-2 text-sm text-ink/65">{t.body}</p>
            <p className="mt-auto pt-6 font-mono text-[11px] tracking-wider text-cobalt uppercase">→ {t.guard}</p>
          </li>
        ))}
      </ul>

      <div className="mt-[12vh] flex flex-wrap items-end justify-between gap-6">
        <h3 data-split className="max-w-[40rem] text-[clamp(1.6rem,2.4vw,3rem)] leading-[1.05] font-normal tracking-[-0.01em]">
          For every size of company, as much protection as it needs.
        </h3>
        <p data-fade className="max-w-[26rem] text-sm text-ink/65">
          The same enclave and the same guards at every level. What changes is how much you turn on, and who holds the keys.
        </p>
      </div>

      <ol data-stagger className="mt-10 grid gap-4 lg:grid-cols-3">
        {LEVELS.map((l, i) => (
          <li
            key={l.level}
            className={`flex flex-col rounded-[4px] p-6 md:p-8 ${i === 2 ? 'bg-cobalt text-white' : 'bg-[#e8eef8] text-ink'}`}
          >
            <div className="flex items-center justify-between gap-3">
              <span className={`font-mono text-[11px] tracking-[0.14em] uppercase ${i === 2 ? 'text-white/70' : 'text-cobalt'}`}>
                Level 0{i + 1} · {l.level}
              </span>
              <span className="sr-only">{l.level} protection</span>
              <span className="flex gap-1" aria-hidden>
                {[0, 1, 2].map(n => (
                  <span
                    key={n}
                    className={`h-3 w-1.5 ${n <= i ? (i === 2 ? 'bg-white' : 'bg-cobalt') : i === 2 ? 'bg-white/25' : 'bg-cobalt/20'}`}
                  />
                ))}
              </span>
            </div>
            <p className="mt-10 text-[clamp(1.6rem,2vw,2.3rem)] leading-tight">{l.who}</p>
            <p className={`mt-2 text-sm ${i === 2 ? 'text-white/70' : 'text-ink/60'}`}>{l.examples}</p>
            <p className={`mt-6 text-[15px] ${i === 2 ? 'text-white/90' : 'text-ink/85'}`}>{l.need}</p>
            <ul className={`mt-6 grid gap-2 border-t pt-6 text-sm ${i === 2 ? 'border-white/20' : 'border-ink/10'}`}>
              {l.uses.map(u => (
                <li key={u} className="flex items-start gap-2.5">
                  <span className={`mt-[0.45em] size-1.5 shrink-0 ${i === 2 ? 'bg-white' : 'bg-cobalt'}`} aria-hidden />
                  {u}
                </li>
              ))}
            </ul>
            <Link
              href={l.start.href as '/app'}
              className={`mt-auto inline-flex items-center gap-2 pt-8 text-sm underline-offset-4 hover:underline ${i === 2 ? 'text-white' : 'text-cobalt'}`}
            >
              {l.start.label} →
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
