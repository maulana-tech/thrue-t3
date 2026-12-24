import Link from 'next/link'
import { Audience } from '@/components/landing/audience'
import { ExploreSections } from '@/components/landing/explore-sections'
import { Features } from '@/components/landing/features'
import { LandingFX } from '@/components/landing/fx'
import { GuardCards } from '@/components/landing/guard-cards'
import { NetworkCircle } from '@/components/landing/network'
import { ScanCli } from '@/components/landing/scan-cli'
import { ArrowLink, Mark, MonoLabel, PixelBand } from '@/components/pieces'
import { PublicHeader } from '@/components/public-header'

const H1 = 'text-[clamp(2.4rem,3.9vw,5rem)] leading-[1] font-normal tracking-[-0.01em]'
const H2 = 'text-[clamp(2.4rem,5vw,6.5rem)] leading-[1] font-normal tracking-[-0.015em]'
const H3 = 'text-[clamp(1.6rem,2.4vw,3rem)] leading-[1.05] font-normal tracking-[-0.01em]'
const BODY = 'text-[clamp(1rem,1vw,1.2rem)] leading-[1.35]'

const STEPS = [
  ['You paste', 'An e-mail, a payroll table or code. Your browser encrypts it for the enclave.'],
  ['The enclave hides', 'Detected accounts, amounts, contacts and keys become placeholders.'],
  ['The model answers', 'It reads placeholders such as {{T3_REDACT_IBAN_1}} and uses them in its reply.'],
  ['You read', 'The enclave puts the real values back and sends the answer to you alone.'],
]

const USES = [
  ['Reply to an invoice', 'Let a model draft the answer. The account number and the amount stay with you.'],
  ['Question a payroll run', 'Ask about the structure of a table without showing anyone its salaries.'],
  ['Give an agent a budget', 'It can request payments within your rules, and it stops where your approval starts.'],
  ['Share a contract for review', 'Find the forgotten key and the open withdrawal before somebody else does.'],
  ['Keep the files you ask about', 'Seal a contract or a pay run once, then ask about it in a chat whenever you need to.'],
  ['Get paid without a back office', 'Send an invoice or a link, and see it paid when the transfer lands on chain.'],
]

export default function Landing() {
  return (
    <div className="theme-light min-h-svh bg-ink text-white">
      <LandingFX />
      <PublicHeader />

      <main>
        <section data-tone="dark" className="relative h-svh min-h-[600px] overflow-hidden bg-cobalt">
          <div className="absolute top-[6vh] left-1/2 aspect-square w-[min(56vh,38vw)] -translate-x-1/2 max-md:top-[10vh] max-md:w-[60vw]">
            <NetworkCircle className="size-full" />
          </div>
          <div className="absolute inset-x-4 bottom-[8vh] md:inset-x-6">
            <MonoLabel className="mb-5 text-white/80">Live on the T3N testnet</MonoLabel>
            <h1 data-split className={`max-w-[62rem] ${H1}`}>
              Put AI to work on your finances. Keep the account numbers to yourself.
            </h1>
            <p data-fade className="mt-5 max-w-[40rem] text-[clamp(0.95rem,1.05vw,1.25rem)] leading-[1.4] text-white/85">
              Thrue-T3 runs inside a Terminal 3 enclave. It hides accounts, amounts and keys before a model reads your text, checks every
              payment and card spend against your rules, and scans your code for leaks.
            </p>
            <div className="mt-7 flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap gap-3">
                <ArrowLink href="/app">Open the app</ArrowLink>
                <ArrowLink href="#about" tone="dark">
                  Who it is for
                </ArrowLink>
              </div>
              <p className="hidden font-mono text-xs text-white/80 md:block">Scroll to see how</p>
            </div>
          </div>
        </section>

        <Audience />

        <section id="how" data-tone="dark" className="relative scroll-mt-20 overflow-hidden bg-cobalt px-4 pt-[14vh] pb-[16vh] md:px-6">
          <MonoLabel className="text-white/90">How it works</MonoLabel>
          <h2 data-split className={`mt-8 max-w-[56rem] ${H2}`}>
            The model gets the question, not the account number.
          </h2>
          <ol data-stagger className="relative mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([title, body], i) => (
              <li
                key={title}
                className="flex min-w-0 flex-col gap-6 rounded-[4px] bg-white/[0.12] p-5 backdrop-blur-[2px] sm:min-h-[15rem] sm:gap-0"
              >
                <span className="font-mono text-[11px] tracking-wider text-white/70">0{i + 1}</span>
                <h3 className="mt-auto text-[clamp(1.3rem,1.6vw,1.9rem)] leading-tight">{title}</h3>
                <p className="mt-3 text-sm break-words text-white/85">{body}</p>
              </li>
            ))}
          </ol>
          <div className="relative mt-24 grid md:grid-cols-12">
            <div className="md:col-span-5 md:col-start-7">
              <h3 data-split className={H3}>
                What is an enclave?
              </h3>
              <p data-fade className={`mt-5 text-white/90 ${BODY}`}>
                A sealed part of a processor that the people who run the machine cannot look into. Ours is on the Terminal 3 network, and
                your browser verifies it before it sends anything.
              </p>
              <div data-fade>
                <ArrowLink href="#guards" className="mt-8">
                  See the three guards
                </ArrowLink>
              </div>
            </div>
          </div>
        </section>

        <PixelBand seed={11} />

        <section id="guards" data-tone="dark" className="scroll-mt-20 bg-ink">
          <div className="grid gap-10 px-4 pt-[12vh] md:grid-cols-2 md:px-6">
            <h2 data-split className="text-[clamp(3.2rem,7.5vw,9rem)] leading-[0.92] font-normal tracking-[-0.02em]">
              Three guards.
              <br />
              One enclave.
            </h2>
            <div className="max-w-[30rem] self-end md:justify-self-end">
              <p data-fade className={`text-white/90 ${BODY}`}>
                One for what you ask, one for what you pay, one for what you share. They use the same detectors and write to the same
                history.
              </p>
              <div data-fade>
                <ArrowLink href="/app" className="mt-6">
                  Open the app
                </ArrowLink>
              </div>
            </div>
          </div>
          <GuardCards />
        </section>

        <section id="features" data-tone="dark" className="scroll-mt-20 bg-ink px-4 pt-[14vh] pb-[16vh] md:px-6">
          <div className="grid gap-10 md:grid-cols-2">
            <div>
              <MonoLabel className="text-white/90">In the app</MonoLabel>
              <h2 data-split className={`mt-8 ${H2}`}>
                Built on the guards.
              </h2>
            </div>
            <p data-fade className={`max-w-[30rem] self-end text-white/90 md:justify-self-end ${BODY}`}>
              Chat, documents, payroll, invoices and identity, each one a call to the same enclave. What the guards hide, check and refuse
              holds for all of them.
            </p>
          </div>
          <Features />
        </section>

        <ExploreSections />

        <ScanCli />

        <section id="uses" data-tone="dark" className="relative scroll-mt-20 overflow-hidden bg-cobalt px-4 py-[16vh] md:px-6">
          <h2 data-split className={`max-w-[56rem] ${H2}`}>
            For the work you would rather not paste.
          </h2>
          <div className="relative mt-16 grid gap-x-12 gap-y-14 md:grid-cols-2">
            {USES.map(([title, body]) => (
              <div key={title} data-fade className="max-w-[34rem]">
                <h3 className={`flex items-start gap-3 ${H3}`}>
                  <span className="mt-[0.45em] size-1.5 shrink-0 bg-white" aria-hidden />
                  {title}
                </h3>
                <p className={`mt-4 pl-[18px] text-white/90 ${BODY}`}>{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section data-tone="light" className="bg-white px-4 pt-[12vh] pb-[16vh] text-cobalt md:px-6">
          <div className="flex flex-col gap-10 rounded-[4px] bg-[#e8eef8] p-6 md:flex-row md:items-end md:justify-between md:p-12">
            <div className="max-w-[44rem]">
              <MonoLabel>Start here</MonoLabel>
              <h2 data-split className={`mt-6 ${H3}`}>
                Look around with sample data. No wallet needed.
              </h2>
            </div>
            <div data-fade>
              <ArrowLink href="/app" tone="solid">
                Open the app
              </ArrowLink>
              <Link href="/docs/quickstart" className="mt-4 block text-sm underline underline-offset-4">
                Or set up your own account
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer data-tone="dark" className="px-4 pt-[12vh] pb-8 md:px-6">
        <div className="grid gap-12 md:grid-cols-4">
          <p className={`max-w-sm md:col-span-2 ${H3}`}>Ask, pay and share with the sensitive parts held back.</p>
          <nav aria-label="App" className="grid content-start gap-2 text-sm">
            <p className="mb-1 font-mono text-[11px] text-white/50 uppercase">App</p>
            {[
              ['/app/chat', 'Chat'],
              ['/app/documents', 'Documents'],
              ['/app/payments', 'Payments'],
              ['/app/invoices', 'Invoices'],
              ['/app/identity', 'Identity'],
              ['/app/scan', 'Scan code'],
              ['/app/history', 'History'],
              ['/docs', 'Docs'],
              ['/usage', 'Usage'],
            ].map(([href, label]) => (
              <Link key={href} href={href} className="hover:underline">
                {label}
              </Link>
            ))}
          </nav>
          <nav aria-label="This page" className="grid content-start gap-2 text-sm">
            <p className="mb-1 font-mono text-[11px] text-white/50 uppercase">This page</p>
            {[
              ['#about', 'Who it is for'],
              ['#how', 'How it works'],
              ['#guards', 'Guards'],
              ['#features', 'In the app'],
              ['#tour', 'Tour'],
              ['#redaction', 'What the model sees'],
              ['#developers', 'For agents'],
              ['#limits', 'Who sees what'],
              ['#cli', 'In your terminal'],
              ['#uses', 'Uses'],
            ].map(([href, label]) => (
              <a key={href} href={href} className="hover:underline">
                {label}
              </a>
            ))}
          </nav>
        </div>
        <div className="mt-[12vh] flex flex-wrap items-end justify-between gap-6 border-t border-white/10 pt-8">
          <span className="inline-flex items-end gap-4">
            <Mark className="h-[clamp(1.8rem,4vw,4rem)]" />
            <span className="font-mono text-[clamp(1.5rem,4.4vw,4.5rem)] leading-none tracking-[0.12em] whitespace-nowrap">THRUE-T3</span>
          </span>
          <p className="font-mono text-[11px] text-white/50">Live on the T3N testnet. Test funds only; do not use real customer data.</p>
        </div>
      </footer>
    </div>
  )
}
