import {
  ArrowUpRightIcon,
  BotIcon,
  CalendarClockIcon,
  EyeOffIcon,
  FingerprintIcon,
  FolderLockIcon,
  MessagesSquareIcon,
  ReceiptIcon,
  ScanSearchIcon,
  SendIcon,
  SirenIcon,
} from 'lucide-react'
import Link from 'next/link'

type Feature = { href: string; title: string; body: string; icon: typeof SendIcon; tag: string }

const GROUPS: { label: string; items: Feature[] }[] = [
  {
    label: 'Ask AI',
    items: [
      {
        href: '/app/chat',
        title: 'Private chat',
        body: 'A conversation with a model. Every message is hidden on the way out and restored on the way back.',
        icon: MessagesSquareIcon,
        tag: 'ai-guard',
      },
      {
        href: '/app/documents',
        title: 'Sealed documents',
        body: 'Keep contracts, invoices and payroll files. PDF and Word are read in your browser; only the text is sealed.',
        icon: FolderLockIcon,
        tag: 'New',
      },
      {
        href: '/app/words',
        title: 'Hidden words',
        body: 'Names of people, clients and projects that detection cannot guess. List them once, hidden everywhere.',
        icon: EyeOffIcon,
        tag: 'ai-guard',
      },
    ],
  },
  {
    label: 'Pay and get paid',
    items: [
      {
        href: '/app/payments',
        title: 'Payments and payroll',
        body: 'Check one payment or a whole pay run against your rules, then pay each line in USDC on Base Sepolia.',
        icon: SendIcon,
        tag: 'ops-guard',
      },
      {
        href: '/app/schedules',
        title: 'Scheduled payments',
        body: 'Rent, salaries, subscriptions. A calendar of what is due, checked again by the rules each time it runs.',
        icon: CalendarClockIcon,
        tag: 'ops-guard',
      },
      {
        href: '/app/invoices',
        title: 'Invoices and links',
        body: 'Send an invoice or a payment link. The transfer is read from the chain and counted once.',
        icon: ReceiptIcon,
        tag: 'ops-guard',
      },
    ],
  },
  {
    label: 'Prove and protect',
    items: [
      {
        href: '/app/identity',
        title: 'Identity and proofs',
        body: 'Add wallets with a signature, then share a proof of one fact, such as “not sanctioned”, without the rest.',
        icon: FingerprintIcon,
        tag: 'id',
      },
      {
        href: '/app/agents',
        title: 'Agents on a leash',
        body: 'Allow an agent for a few days and a few actions. It asks; you approve beyond its limit.',
        icon: BotIcon,
        tag: 'ops-guard',
      },
      {
        href: '/app/scan',
        title: 'Scan code',
        body: 'Paste, upload a folder, connect a GitHub repository, or run thrue-scan --enclave in your terminal with your T3N key. Leaked keys and risky payment code, found without a model.',
        icon: ScanSearchIcon,
        tag: 'sec-guard',
      },
    ],
  },
  {
    label: 'Coming soon',
    items: [
      {
        href: '/docs/watchdog',
        title: 'Watchdog for your SOC',
        body: 'Watches the enclave’s audit trail, the system’s logs and the enclave itself, raises alerts on rules you set, and sends them to Slack, a webhook or a SIEM such as Splunk, Elastic or Datadog. Types and counts only, never your text.',
        icon: SirenIcon,
        tag: 'Soon',
      },
    ],
  },
]

export function Features() {
  return (
    <div className="mt-16 grid gap-16">
      {GROUPS.map(g => (
        <div key={g.label}>
          <p data-fade className="mb-5 font-mono text-[11px] tracking-wider text-white/60 uppercase">
            {g.label}
          </p>
          <ul data-stagger className="grid gap-3 md:grid-cols-3">
            {g.items.map(f => (
              <li key={f.href} className={f.tag === 'Soon' ? 'md:col-span-3' : undefined}>
                <Link
                  href={f.href}
                  className={`group flex h-full min-h-[11rem] flex-col rounded-[4px] p-5 outline-none transition-colors hover:bg-white/[0.12] focus-visible:ring-2 focus-visible:ring-white/60 md:min-h-[15rem] ${f.tag === 'Soon' ? 'border border-dashed border-white/25 bg-transparent' : 'bg-white/[0.06]'}`}
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="grid size-10 place-items-center rounded-[4px] bg-white/[0.08] transition-colors group-hover:bg-cobalt">
                      <f.icon className="size-[18px]" aria-hidden />
                    </span>
                    <span
                      className={
                        f.tag === 'New' || f.tag === 'Soon'
                          ? 'rounded-[3px] bg-white px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-cobalt uppercase'
                          : 'font-mono text-[10px] tracking-wider text-white/50 uppercase'
                      }
                    >
                      {f.tag}
                    </span>
                  </span>
                  <span className="mt-auto flex items-center gap-2 pt-6 md:pt-10 text-[clamp(1.25rem,1.5vw,1.7rem)] leading-tight">
                    {f.title}
                    <ArrowUpRightIcon
                      className="size-4 opacity-0 transition-[opacity,transform] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100"
                      aria-hidden
                    />
                  </span>
                  <span className="mt-3 text-sm text-white/75">{f.body}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
