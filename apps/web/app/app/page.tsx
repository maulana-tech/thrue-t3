'use client'
import { parseEndpoint } from '@thrue/ai-guard/gateway'
import { listPayments } from '@thrue/ops-guard'
import { history } from '@thrue/t3n/audit'
import { CreditCardIcon, MessageSquareLockIcon, RadarIcon, RefreshCwIcon, SendIcon } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useState } from 'react'
import { AuditTable } from '@/components/audit-table'
import { CardRow } from '@/components/cards/card-face'
import { CardFolder } from '@/components/cards/card-folder'
import { ConnectWallet } from '@/components/connect-wallet'
import { Submit, useAction, useLoad } from '@/components/form'
import { Banner, Card, PageHeader, Stat } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Button } from '@/components/ui/button'
import { getCards } from '@/lib/cards'
import { money } from '@/lib/links'

// Quick tasks and Chat are the two calls that hide values before a model sees them.
const REDACTING = new Set(['safe_llm_call', 'safe_chat'])
const sum = (counts: { count: number }[]) => counts.reduce((n, c) => n + c.count, 0)

export default function Overview() {
  const { call, allow, preview, did, model, sponsored, trialAgent, backToTrial } = useSession()
  const [connecting, setConnecting] = useState(false)
  const load = useCallback(async () => {
    // cards are a side panel: an older gateway without them must not break the overview
    const [audit, payments, cards] = await Promise.all([
      history(call, { limit: 50 }),
      listPayments(call, { limit: 50 }),
      getCards(call).catch(() => null),
    ])
    return { audit, payments, cards }
  }, [call])
  const { data, error } = useLoad(load)
  const permission = useAction(() => allow(model ? parseEndpoint(model.baseUrl)?.host : undefined))

  const entries = data?.audit.entries ?? []
  const waiting = data?.payments.decisions.filter(d => d.decision === 'approval_required').length
  const show = (n: number | undefined) => (data ? (n ?? 0) : '–')
  const recent = data?.audit.next_cursor ? 'In your last 50 calls' : 'In all your calls'

  return (
    <>
      <PageHeader label="Overview" title="What the guards did for you">
        Counts come from your own audit trail. It holds types and numbers, never your text.
      </PageHeader>
      {error && <Banner tone="bad">{error}</Banner>}
      {sponsored && (
        <Banner tone="info" className="flex flex-wrap items-center justify-between gap-3">
          <span>
            {trialAgent ? (
              <>
                You are on the trial, with a T3N agent of your own: <span className="font-mono text-xs break-all">{trialAgent}</span>.
                Thrue-T3 funded it, and its credits pay for your calls.
              </>
            ) : (
              'You are on the trial: Thrue-T3 pays for your calls through its own agent.'
            )}{' '}
            Connect your own T3N wallet to keep your data under your own account. Test credits are free.
          </span>
          <span className="flex shrink-0 gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/docs/own-wallet">Get a T3N wallet</Link>
            </Button>
            <Button size="sm" onClick={() => setConnecting(true)}>
              Connect T3N wallet
            </Button>
          </span>
        </Banner>
      )}
      {backToTrial && (
        <Banner tone="ok" className="flex flex-wrap items-center justify-between gap-3">
          <span>Your T3N wallet is connected: your calls are signed by it and paid from its own credits.</span>
          <Button size="sm" variant="outline" onClick={backToTrial}>
            Back to the trial account
          </Button>
        </Banner>
      )}
      <ConnectWallet open={connecting} onOpenChange={setConnecting} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Stat
          href="/app/ask"
          icon={<MessageSquareLockIcon />}
          label="Values redacted"
          value={show(sum(entries.filter(e => REDACTING.has(e.action)).flatMap(e => e.counts)))}
          hint={recent}
        />
        <Stat href="/app/payments" icon={<SendIcon />} label="Waiting for you" value={show(waiting)} hint="Payments to approve" />
        <Stat
          href="/app/scan"
          icon={<RadarIcon />}
          label="Scan findings"
          value={show(sum(entries.filter(e => e.action === 'scan').flatMap(e => e.counts)))}
          hint={recent}
        />
      </div>
      <CardsPanel state={data?.cards ?? null} loaded={!!data} />
      <Card
        title="Latest activity"
        flush={entries.length > 0}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/app/history">All activity</Link>
          </Button>
        }
      >
        <AuditTable entries={data ? entries.slice(0, 5) : undefined} />
      </Card>
      {!sponsored && (
        <Card
          title="Permission"
          description="T3N lets the gateway reach the model and the chain for you only while you allow it. The permission lasts 90 days."
        >
          <p className="mb-4 font-mono text-xs break-all text-muted-foreground">{did}</p>
          <Submit
            type="button"
            variant="outline"
            pending={permission.pending}
            disabled={preview}
            icon={<RefreshCwIcon />}
            onClick={() => permission.start()}
          >
            Renew permission
          </Submit>
          {permission.error && (
            <Banner tone="bad" className="mt-4">
              {permission.error}
            </Banner>
          )}
        </Card>
      )}
    </>
  )
}

function CardsPanel({ state, loaded }: { state: Awaited<ReturnType<typeof getCards>> | null; loaded: boolean }) {
  const router = useRouter()
  const cards = state?.cards ?? []
  const open = cards.filter(c => c.status !== 'closed')
  const hero = open.find(c => c.status === 'active') ?? open[0]
  const usd = (n: number) => money(n, 'USDC')
  const left = open.reduce((n, c) => n + c.remaining_minor, 0)
  return (
    <Card
      title="Cards"
      description={
        state?.program
          ? `${open.length} open · ${usd(left)} left to spend · ${usd(state.program.balance_minor)} in the card account`
          : 'Company cards with budgets and limits, checked in the enclave and paid on chain.'
      }
      actions={
        <Button asChild variant="outline" size="sm">
          <Link href="/app/cards">{state?.program ? 'All cards' : 'Set up cards'}</Link>
        </Button>
      }
    >
      {!loaded ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !hero ? (
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-dashed p-5">
          <span className="grid size-10 place-items-center rounded-full bg-accent text-accent-foreground">
            <CreditCardIcon className="size-5" />
          </span>
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">
            {state?.program
              ? 'No card yet. Give one a budget, limits and the merchants it may pay.'
              : 'Name a card account, deposit USDC, then give each team or agent a card of its own.'}
          </p>
          <Button asChild size="sm">
            <Link href="/app/cards">{state?.program ? 'New card' : 'Set up cards'}</Link>
          </Button>
        </div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[24rem_1fr]">
          <CardFolder card={hero} />
          <div className="grid content-start gap-1">
            {open.slice(0, 5).map(c => (
              <CardRow key={c.id} card={c} selected={false} onSelect={() => router.push('/app/cards')} />
            ))}
          </div>
        </div>
      )}
    </Card>
  )
}
