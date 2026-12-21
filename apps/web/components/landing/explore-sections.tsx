import {
  ArrowDown,
  ArrowUpRight,
  Braces,
  Code2,
  EyeOff,
  FileText,
  Fingerprint,
  KeyRound,
  LockKeyhole,
  MessageSquare,
  ScrollText,
  Shield,
  Terminal,
  Users,
} from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { AgentTerminal } from './agent-terminal'
import styles from './explore.module.css'
import { ModuleCardMotion } from './module-card-motion'
import { ProductTour } from './product-tour'
import { RouteDiagram } from './route-diagram'

function Heading({ eyebrow, title, lead }: { eyebrow: string; title: string; lead: string }) {
  return (
    <div className={styles.heading}>
      <span className={styles.eyebrow}>{eyebrow}</span>
      <h2 data-split>{title}</h2>
      <p data-fade>{lead}</p>
    </div>
  )
}

function Signal({ children, icon, phase }: { children: ReactNode; icon: ReactNode; phase: number }) {
  return (
    <div className={styles.signal} data-module-phase={phase}>
      <span className={styles.signalHighlight} data-module-highlight />
      <span>{icon}</span>
      <span>{children}</span>
    </div>
  )
}

const NAV = [
  ['#tour', 'Tour'],
  ['#redaction', 'What the model sees'],
  ['#developers', 'For agents'],
  ['#limits', 'Who sees what'],
] as const

const PILLARS = [
  [
    <LockKeyhole key="i" size={23} />,
    'Rules in the enclave',
    'The contract decides. A prompt, a browser or our server cannot talk it out of a rule.',
  ],
  [
    <Fingerprint key="i" size={23} />,
    'Your own identity',
    'You sign in with a wallet and pay from your own credits. There is no shared account.',
  ],
  [
    <KeyRound key="i" size={23} />,
    'Your model, your key',
    'Use the built-in model, or bring your own endpoint and key. Your key is used for the call and not stored.',
  ],
  [
    <ScrollText key="i" size={23} />,
    'Decisions you can explain',
    'Old versions of your policy are kept, and each receipt names the one that was used.',
  ],
] as const

const DECISION = [
  'Is there a policy, and is it not paused?',
  'Is anyone in it on the sanctions list?',
  'Is everyone in it on your allowlist?',
  'Is it within the limits for one payment and for the day?',
  'Is it large enough to need your approval?',
]

const GLOSSARY = [
  ['Enclave', 'A sealed part of a processor. Even the people who run the machine cannot look inside.'],
  ['DID', 'Your account id on the Terminal 3 network. It starts with did:t3n.'],
  ['Placeholder', 'The word that stands in for a hidden value, such as {{T3_REDACT_IBAN_1}}.'],
  ['Permission', 'What you allow an agent to do, with an end date. Terminal 3 calls it a grant.'],
  ['Credits', 'What a call costs on the network. On the testnet they are free.'],
] as const

const INVOKE = `import { invoke } from '@terminal3/t3n-sdk'

await invoke({
  baseUrl: 'https://cn-api.sg.testnet.t3n.terminal3.io',
  apiKey: process.env.AGENT_API_KEY,
  request: {
    contract_id: 'z:<gateway>:thrue-gateway',
    contract_version: '<version>',
    function_name: 'guard-action',
    pii_did: 'did:t3n:<you>',
    input,
  },
})`

const PRESETS = [
  {
    id: 'invoice',
    icon: <FileText size={22} />,
    title: 'Invoices and e-mail',
    body: 'Hides bank accounts, amounts, contacts and wallet addresses.',
    before: 'EUR 5,000 to DE89 3704…',
    after: 'EUR {{…AMOUNT_1}} to {{…IBAN_1}}',
  },
  {
    id: 'payroll',
    icon: <Users size={22} />,
    title: 'Payroll',
    body: 'The strictest. Also hides every number with four or more digits, except years.',
    before: 'employee-01, 8500',
    after: 'employee-01, {{…AMOUNT_1}}',
  },
  {
    id: 'code-review',
    icon: <Code2 size={22} />,
    title: 'Code review',
    body: 'Hides keys, passwords and contacts. Amounts stay, because the review needs them.',
    before: 'key = "sk_live_…"',
    after: 'key = "{{…API_KEY_1}}"',
  },
]

const NAMES = [
  [
    'Names of people and companies',
    'They look like any other word, so they are not recognised. You list the ones to hide, and they are then hidden everywhere.',
  ],
  ['When redaction fails', 'The call stops. There is no path that sends the original text instead.'],
  ['Links in the answer', 'A value is never put back inside a link, so a hidden instruction in your text cannot use one to send it away.'],
] as const

const SEES = [
  ['The enclave', 'Everything, for one call', 'It needs your text to redact it and to restore the answer. It does not store the text.'],
  [
    'The model provider',
    'Placeholders, and what we missed',
    'Anything the detectors do not recognise reaches the provider as you wrote it.',
  ],
  ['Our web server', 'Encrypted traffic', 'It sees sizes, times and IP addresses. It holds no key to your data.'],
  ['The network', 'That you made a call', 'Your account id, the credits used, and labels such as the guard and the result.'],
  [
    'Us, as the operator',
    'Stored records',
    'The network lets an operator open its own storage. That means history entries, and payment receipts with their names and amounts.',
  ],
] as const

const FAQ = [
  [
    'Is everything sensitive detected?',
    'No. Detection follows fixed patterns, so it is a safeguard and not a guarantee. Read your text before you send it.',
  ],
  ['Does ops-guard move money?', 'No. It decides and keeps a receipt. Whoever pays must check that receipt first.'],
  [
    'Are the receipts signed?',
    'Not yet. The network does not offer signing to contracts like ours so far. Each receipt has a fingerprint that is tied to the call.',
  ],
  ['Does a clean scan mean my code is safe?', 'No. The scan looks for known patterns. It does not replace a review.'],
  [
    'Which model answers?',
    'Featherless by default. You can also enter the endpoint, key and model name of any provider with OpenAI’s chat format. Redaction is the same for all of them.',
  ],
  [
    'What does it cost?',
    'Calls use your own Terminal 3 credits. On the testnet those are free test credits. With your own model provider, that provider bills you as usual.',
  ],
] as const

export function ExploreSections() {
  return (
    <>
      <section id="tour" data-tone="dark" className={`${styles.section} ${styles.tourSection}`}>
        <nav className={styles.sectionNav} aria-label="More on this page">
          {NAV.map(([href, label]) => (
            <a key={href} href={href}>
              {label}
              <ArrowDown size={12} aria-hidden="true" />
            </a>
          ))}
        </nav>
        <Heading
          eyebrow="PRODUCT TOUR"
          title="Five screens, one habit"
          lead="Check first, then send or pay. This is what that looks like in the app."
        />
        <ProductTour />
      </section>

      <section id="redaction" data-tone="dark" className={styles.section}>
        <Heading
          eyebrow="WHAT THE MODEL SEES"
          title="The question arrives. The values stay behind."
          lead="Pick the kind of text, and the enclave decides what has to be hidden before the model is called."
        />
        <ModuleCardMotion className={styles.aiGrid}>
          {PRESETS.map(p => (
            <article key={p.id} className={styles.aiCard}>
              <div className={styles.aiVisual} data-module-visual={p.id} aria-hidden="true">
                <div className={styles.aiPixels} />
                <div className={styles.miniWindow}>
                  <div className={styles.windowBar}>
                    <span>{p.icon} THRUE-TERM</span>
                    <EyeOff size={15} />
                  </div>
                  <div className={styles.aiSteps}>
                    <Signal phase={0} icon={<FileText size={15} />}>
                      {p.before}
                    </Signal>
                    <ArrowDown size={14} data-module-phase={1} data-module-connector />
                    <Signal phase={2} icon={<Braces size={15} />}>
                      {p.after}
                    </Signal>
                    <ArrowDown size={14} data-module-phase={3} data-module-connector />
                    <Signal phase={4} icon={<MessageSquare size={15} />}>
                      Model
                    </Signal>
                  </div>
                </div>
              </div>
              <div className={styles.aiCopy}>
                <span className={styles.eyebrow}>PRESET</span>
                <h3>{p.title}</h3>
                <p>{p.body}</p>
              </div>
            </article>
          ))}
        </ModuleCardMotion>
        <div className={styles.moreAi}>
          {NAMES.map(([title, body]) => (
            <div key={title}>
              <span className={styles.smallDiamond} aria-hidden="true" />
              <h3>{title}</h3>
              <p>{body}</p>
            </div>
          ))}
        </div>
        <div className={styles.sectionFoot}>
          <p>
            <Shield size={17} aria-hidden="true" />
            Unsure which to choose? Payroll is the default, because it hides the most.
          </p>
          <Link href="/app/ask">
            Try ai-guard
            <ArrowUpRight size={16} />
          </Link>
        </div>
      </section>

      <section id="developers" data-tone="dark" className={`${styles.section} ${styles.cliSection}`}>
        <div className={styles.cliGrid}>
          <div className={styles.cliIntro}>
            <Heading
              eyebrow="FOR AGENTS"
              title="One call from your own agent"
              lead="An agent needs no browser and no wallet. It sends one request with its own key and names you as the person it acts for."
            />
            <div className={styles.packageName}>
              <Terminal size={20} aria-hidden="true" />
              <code>@terminal3/t3n-sdk</code>
            </div>
            <p className={styles.smallNote}>You allow the agent first, in the app. It pays from its own credits.</p>
            <Link className={styles.textLink} href="/app/agents">
              Manage agents
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <div className={styles.cliWorkspace}>
            <div className={styles.setup}>
              <span className={styles.eyebrow}>THE CALL</span>
              <pre>
                <code>{INVOKE}</code>
              </pre>
            </div>
            <AgentTerminal />
          </div>
        </div>
        <div className={styles.cliNotes}>
          <p>
            The gateway is not on the testnet yet, so these calls do not work today. The input is what the contract accepts in our tests.
          </p>
          <p>Send the same request_id again if a payment request fails halfway. It is then counted once.</p>
        </div>
      </section>

      <section id="limits" data-tone="dark" className={`${styles.section} ${styles.researchSection}`}>
        <Heading
          eyebrow="WHO SEES WHAT"
          title="Know where your data goes"
          lead="A tool for confidential text should say plainly who can read it, including where that is us."
        />
        <div className={styles.researchStats}>
          {[
            ['3', 'guards in one contract'],
            ['32 KiB', 'of text or code per call'],
            ['24 h', 'to approve a payment'],
            ['7', 'risky payment patterns'],
          ].map(([value, what]) => (
            <div key={what}>
              <strong>{value}</strong>
              <span>{what}</span>
            </div>
          ))}
        </div>
        <p className={styles.statNote}>These are limits built into the contract, not usage figures.</p>
        <RouteDiagram />
        <div className={styles.pillars}>
          {PILLARS.map(([icon, title, body]) => (
            <article key={title} className={styles.pillar}>
              {icon}
              <h3>{title}</h3>
              <p>{body}</p>
            </article>
          ))}
        </div>
        <h3 className={styles.researchSubheading}>How a payment is decided</h3>
        <ol className={styles.researchSteps}>
          {DECISION.map((question, i) => (
            <li key={question}>
              <span>{String(i + 1).padStart(2, '0')}</span>
              <p>{question}</p>
            </li>
          ))}
        </ol>
        <h3 className={styles.researchSubheading}>Who can read what</h3>
        <div className={styles.methodList}>
          {SEES.map(([who, what, why], i) => (
            <details key={who} className={styles.method}>
              <summary>
                <span className={styles.methodNumber}>{String(i + 1).padStart(2, '0')}</span>
                <h3>{who}</h3>
                <span className={styles.methodTag}>{what}</span>
                <span className={styles.methodToggle} aria-hidden="true">
                  +
                </span>
              </summary>
              <div className={styles.methodBody}>
                <p>{why}</p>
              </div>
            </details>
          ))}
        </div>
        <div className={styles.faq}>
          <h3>Fair questions</h3>
          {FAQ.map(([q, a]) => (
            <details key={q} className={styles.method}>
              <summary>
                {q}
                <span className={styles.methodToggle} aria-hidden="true">
                  +
                </span>
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
        <div className={styles.glossary}>
          <h3>Words we use</h3>
          <dl>
            {GLOSSARY.map(([word, meaning]) => (
              <div key={word}>
                <dt>{word}</dt>
                <dd>{meaning}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </>
  )
}
