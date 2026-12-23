'use client'
import { type AuditEntry, history } from '@thrue/t3n/audit'
import {
  ActivityIcon,
  ArrowRightIcon,
  BellRingIcon,
  BotIcon,
  CpuIcon,
  FileWarningIcon,
  GaugeIcon,
  RadarIcon,
  ServerIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  WebhookIcon,
} from 'lucide-react'
import Link from 'next/link'
import { useCallback } from 'react'
import { useLoad } from '@/components/form'
import { Banner, Card, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { cn } from '@/lib/utils'

const WEEK = 7 * 86_400

const AI = new Set(['safe_llm_call', 'safe_chat'])

/** What a watchdog would raise, counted from the history the enclave already keeps. Types and counts only. */
function signals(entries: AuditEntry[], now: number) {
  const recent = entries.filter(e => now - e.at <= WEEK)
  const count = (f: (e: AuditEntry) => boolean) => recent.filter(f).length
  return {
    total: recent.length,
    rows: [
      {
        icon: ShieldAlertIcon,
        title: 'Stopped before the model',
        body: 'A detected value was still in the outgoing text, so nothing was sent.',
        n: count(e => AI.has(e.action) && e.outcome === 'redaction_failed'),
        tone: 'bad',
      },
      {
        icon: CpuIcon,
        title: 'Model calls that failed',
        body: 'The provider refused, ran out of credit or did not answer.',
        n: count(e => AI.has(e.action) && /^(provider_|egress_|not_configured)/.test(e.outcome)),
        tone: 'warn',
      },
      {
        icon: FileWarningIcon,
        title: 'Payments denied',
        body: 'Outside your rules: not allowed, above a limit, or sanctioned.',
        n: count(e => e.action === 'guard_action' && e.outcome === 'denied'),
        tone: 'bad',
      },
      {
        icon: BellRingIcon,
        title: 'Waiting for approval',
        body: 'Above your approval limit, or from an agent that must wait.',
        n: count(e => e.action === 'guard_action' && e.outcome === 'approval_required'),
        tone: 'warn',
      },
      {
        icon: RadarIcon,
        title: 'Scans with findings',
        body: 'Code that held a key, personal data or a payment risk.',
        n: count(e => e.action === 'scan' && e.counts.some(c => c.count > 0)),
        tone: 'warn',
      },
      {
        icon: BotIcon,
        title: 'Calls made by agents',
        body: 'Everything an agent did for you, to compare with what you allowed.',
        n: count(e => !!e.agent),
        tone: 'info',
      },
    ],
  }
}

const PLANNED = [
  {
    icon: ActivityIcon,
    title: 'Enclave activity',
    body: 'Watch the audit trail of every guard as it is written: redaction stops, denied payments, sanctions hits, approvals left waiting.',
  },
  {
    icon: ServerIcon,
    title: 'System logs',
    body: 'Bring in the web server, the scheduler and T3N node events, so a failed run or a burst of rate limits shows next to what caused it.',
  },
  {
    icon: ShieldCheckIcon,
    title: 'Enclave integrity',
    body: 'Alert when the contract version, its measurement or its grants change, and when the sponsor runs low on credit.',
  },
  {
    icon: GaugeIcon,
    title: 'Rules and alerts',
    body: 'Thresholds per signal: five denied payments in an hour, an agent outside its hours, a scan with a critical finding.',
  },
  {
    icon: WebhookIcon,
    title: 'SOC integration',
    body: 'Send alerts and the trail to a webhook, Slack, or a SIEM such as Splunk, Elastic, Datadog or Sentinel, as types and counts only.',
  },
  {
    icon: BotIcon,
    title: 'Agent watch',
    body: 'A timeline per agent: what it called, what was refused, and how close it came to its limits.',
  },
] as const

const TONE: Record<string, string> = {
  bad: 'bg-bad text-bad-foreground',
  warn: 'bg-warn text-warn-foreground',
  info: 'bg-info text-info-foreground',
}

export default function WatchdogPage() {
  const { call } = useSession()
  const { data, error } = useLoad(useCallback(() => history(call, { limit: 100 }), [call]))
  const s = data && signals(data.entries, Math.floor(Date.now() / 1000))
  return (
    <>
      <PageHeader
        label="Protect"
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            Watchdog
            <span className="rounded-full bg-primary px-2.5 py-0.5 align-middle font-mono text-[11px] tracking-wider text-primary-foreground uppercase">
              Coming soon
            </span>
          </span>
        }
        actions={
          <Link href="/docs/watchdog" className="inline-flex items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline">
            What is planned <ArrowRightIcon className="size-4" />
          </Link>
        }
      >
        A security operations view for your account: it watches the enclave's trail, the system's logs and the enclave itself, and tells you
        or your SOC when something needs a look. It reads types and counts, never your text.
      </PageHeader>

      <Card
        title="What it would raise this week"
        description="Counted from your own history, which the enclave already keeps. Alerts and integrations are not live yet."
      >
        {error && <Banner tone="bad">{error}</Banner>}
        {!s && !error && <p className="text-sm text-muted-foreground">Reading your history…</p>}
        {s && (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {s.rows.map(r => (
              <li key={r.title} className="flex gap-3 rounded-lg border p-4 animate-in fade-in-0">
                <span
                  className={cn(
                    'grid size-9 shrink-0 place-items-center rounded-lg',
                    r.n ? TONE[r.tone] : 'bg-muted text-muted-foreground',
                  )}
                >
                  <r.icon className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-baseline gap-2">
                    <span className="font-mono text-2xl tabular-nums">{r.n}</span>
                    <span className="text-sm font-medium">{r.title}</span>
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">{r.body}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {s && (
          <p className="mt-4 text-xs text-muted-foreground">
            {s.total} {s.total === 1 ? 'call' : 'calls'} in the last 7 days, from your latest 100. See them all under{' '}
            <Link href="/app/history" className="text-primary underline-offset-4 hover:underline">
              Activity
            </Link>
            .
          </p>
        )}
      </Card>

      <section className="grid gap-3">
        <h2 className="text-sm font-medium">What is planned</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PLANNED.map(p => (
            <li key={p.title} className="relative rounded-xl border border-dashed bg-card p-5">
              <span className="absolute top-4 right-4 font-mono text-[10px] tracking-wider text-muted-foreground uppercase">Soon</span>
              <p.icon className="size-5 text-primary" />
              <p className="mt-4 font-medium">{p.title}</p>
              <p className="mt-1.5 text-sm text-muted-foreground">{p.body}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
