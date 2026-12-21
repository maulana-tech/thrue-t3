import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUpRight,
  Bot,
  EyeOff,
  FileText,
  Fingerprint,
  Gavel,
  KeyRound,
  ListChecks,
  LockKeyhole,
  MessageSquare,
  Radar,
  ScrollText,
  ShieldCheck,
  UserCheck,
  Wallet,
} from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Mark } from '@/components/pieces'
import { ModuleCardMotion } from './module-card-motion'
import styles from './module-cards.module.css'

function Step({ icon, children, phase = 0 }: { icon: ReactNode; children: ReactNode; phase?: number }) {
  return (
    <div className={styles.step} data-module-phase={phase}>
      <span className={styles.stepHighlight} data-module-highlight />
      <span className={styles.stepIcon}>{icon}</span>
      <span>{children}</span>
    </div>
  )
}

/** Steps under each other, joined by arrows. */
function Flow({ steps }: { steps: [ReactNode, string][] }) {
  return (
    <div className={styles.verticalFlow}>
      {steps.map(([icon, text], i) => (
        <div key={text} className="contents">
          {i > 0 && <ArrowDown className={styles.connector} size={14} data-module-connector data-module-phase={i * 2 - 1} />}
          <Step phase={i * 2} icon={icon}>
            {text}
          </Step>
        </div>
      ))}
    </div>
  )
}

const CARDS: { id: string; tag: string; title: string; body: string; window: string; href?: string; preview: ReactNode }[] = [
  {
    id: 'ai',
    tag: 'ai-guard',
    title: 'Ask a model without handing over the values',
    body: 'Accounts, cards, contacts, amounts and keys that are detected become placeholders. The model works on those, and the enclave puts the values back into the answer.',
    window: 'Ask a model',
    href: '/app/ask',
    preview: (
      <Flow
        steps={[
          [<EyeOff key="i" size={17} />, 'Values become placeholders'],
          [<MessageSquare key="i" size={17} />, 'The model answers'],
          [<LockKeyhole key="i" size={17} />, 'Values return in the enclave'],
        ]}
      />
    ),
  },
  {
    id: 'ops',
    tag: 'ops-guard',
    title: 'Decide on payments before they happen',
    body: 'Allowlist, limits, sanctions list and duplicate invoices are checked in the enclave. An agent can ask for a payment. Only you can approve one.',
    window: 'Payments',
    href: '/app/payments',
    preview: (
      <>
        <div className={styles.selectionTitle} data-module-phase={0}>
          <Wallet size={17} />
          Payment request
        </div>
        <div className={styles.inspections}>
          <Step phase={1} icon={<ListChecks size={16} />}>
            Allowlist and sanctions
          </Step>
          <Step phase={2} icon={<Gavel size={16} />}>
            Payment and daily limits
          </Step>
          <Step phase={3} icon={<UserCheck size={16} />}>
            Your approval, when needed
          </Step>
        </div>
      </>
    ),
  },
  {
    id: 'sec',
    tag: 'sec-guard',
    title: 'Check code before you share it',
    body: 'Finds leaked secrets, personal data and risky payment code, line by line. What it shows you leaves out the text of strings and comments.',
    window: 'Scan code',
    href: '/app/scan',
    preview: (
      <>
        <span className={styles.scanner} data-module-scanner />
        <div className={styles.inspections}>
          <Step phase={0} icon={<KeyRound size={16} />}>
            Keys, tokens, seed phrases
          </Step>
          <Step phase={1} icon={<Fingerprint size={16} />}>
            Contacts, ids, bank accounts
          </Step>
          <Step phase={2} icon={<Radar size={16} />}>
            Unlimited approvals, open withdrawals
          </Step>
        </div>
      </>
    ),
  },
  {
    id: 'audit',
    tag: 'Shared by all three',
    title: 'A history that says what, not who or how much',
    body: 'Every call leaves an entry with its time, its result and the kinds of values found. Payment receipts are kept apart, because an approver has to see the name and the amount.',
    window: 'History',
    href: '/app/history',
    preview: (
      <Flow
        steps={[
          [<ShieldCheck key="i" size={17} />, 'A guard finishes a call'],
          [<ScrollText key="i" size={17} />, 'Types and counts are written'],
        ]}
      />
    ),
  },
  {
    id: 'enclave',
    tag: 'Terminal 3 network',
    title: 'Encrypted from your browser to the enclave',
    body: 'Your browser checks the enclave before it sends anything. Our server only passes on traffic that it cannot read.',
    window: 'Connection',
    preview: (
      <>
        <div className={styles.compare}>
          {(
            [
              [<FileText key="i" size={28} strokeWidth={1.25} />, 'Your browser', 'encrypts'],
              [<LockKeyhole key="i" size={28} strokeWidth={1.25} />, 'The enclave', 'decrypts'],
            ] as const
          ).map(([icon, name, does], i) => (
            <div className={styles.compareNode} key={name} data-module-phase={i}>
              <span className={styles.stepHighlight} data-module-highlight />
              {icon}
              <strong>{name}</strong>
              <span>{does}</span>
            </div>
          ))}
        </div>
        <div className={styles.caption} data-module-phase={3}>
          <ArrowLeftRight size={15} />
          Our relay sees sizes and times
        </div>
      </>
    ),
  },
  {
    id: 'batch',
    tag: 'ops-guard',
    title: 'Payroll and invoices, without paying twice',
    body: 'One bad line stops the whole payroll, and the receipt names that line. An invoice number or a payroll period that was already cleared is refused.',
    window: 'Payroll',
    href: '/app/payments',
    preview: (
      <>
        <div className={styles.sources}>
          <Step icon={<FileText size={16} />}>employee-01</Step>
          <Step icon={<FileText size={16} />}>employee-02</Step>
        </div>
        <svg data-module-phase={2} data-module-connector aria-hidden="true" className={styles.tree} viewBox="0 0 300 40" fill="none">
          <path d="M75 0v15h150V0M150 15v25" stroke="currentColor" />
        </svg>
        <Step phase={3} icon={<Gavel size={18} />}>
          One decision
        </Step>
        <div className={styles.caption} data-module-phase={4}>
          <ListChecks size={13} />
          Every line has to pass
        </div>
      </>
    ),
  },
  {
    id: 'agents',
    tag: 'Permissions',
    title: 'Let an agent help, on your terms',
    body: 'Choose what it may do and until when, and take it back at any time. It cannot approve a payment, change your policy or read your history.',
    window: 'Agents',
    href: '/app/agents',
    preview: (
      <>
        <div className={styles.selectionTitle} data-module-phase={0}>
          <Bot size={17} />
          Agent
        </div>
        <div className={styles.selectionBranches}>
          {(
            [
              [<Wallet key="i" size={16} />, 'Request', 'you allow it'],
              [<LockKeyhole key="i" size={16} />, 'Approve', 'never'],
            ] as const
          ).map(([icon, what, rule]) => (
            <div key={what}>
              <ArrowDown size={14} data-module-connector data-module-phase={1} />
              <Step phase={2} icon={icon}>
                {what}
              </Step>
              <ArrowDown size={14} data-module-connector data-module-phase={3} />
              <span className={styles.chip} data-module-phase={4}>
                {rule}
              </span>
            </div>
          ))}
        </div>
      </>
    ),
  },
  {
    id: 'closed',
    tag: 'All guards',
    title: 'When something fails, nothing goes out',
    body: 'No policy means no payment. No sanctions list means no payment. If a value could still leak after redaction, the model is not called.',
    window: 'Final check',
    preview: (
      <Flow
        steps={[
          [<EyeOff key="i" size={17} />, 'Text is redacted'],
          [<Radar key="i" size={17} />, 'Checked once more'],
          [<LockKeyhole key="i" size={17} />, 'In doubt, it stops here'],
        ]}
      />
    ),
  },
]

export function GuardCards() {
  return (
    <ModuleCardMotion className={styles.grid}>
      {CARDS.map((c, i) => {
        const content = (
          <>
            <div className={styles.visual} data-module-visual={c.id} aria-hidden="true">
              <div className={styles.pixels} />
              <div className={styles.window}>
                <div className={styles.toolbar}>
                  <span className={styles.brand}>
                    <Mark className="h-3.5" /> THRUE-TERM
                  </span>
                  <span className={styles.windowLabel}>{c.window}</span>
                </div>
                <div className={styles.screen}>{c.preview}</div>
              </div>
              <span className={styles.diagramLabel}>Diagram, not live data</span>
            </div>
            <div className={styles.copy}>
              <div className={styles.cardMeta}>
                <span>{String(i + 1).padStart(2, '0')}</span>
                <span>{c.tag}</span>
              </div>
              <h3>{c.title}</h3>
              <p>{c.body}</p>
              {c.href && (
                <span className={styles.action}>
                  <span>Open in the app</span>
                  <ArrowUpRight size={17} aria-hidden="true" />
                </span>
              )}
            </div>
          </>
        )
        return (
          <article className={styles.card} key={c.id}>
            {c.href ? (
              <Link className={styles.cardLink} href={c.href}>
                {content}
              </Link>
            ) : (
              content
            )}
          </article>
        )
      })}
    </ModuleCardMotion>
  )
}
