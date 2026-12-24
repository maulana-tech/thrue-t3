import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { UsageSnapshot } from '@thrue/t3n/audit'
import { MessageSquareLockIcon, UsersIcon, ZapIcon } from 'lucide-react'
import type { Metadata } from 'next'
import { Banner, Card, Empty, Stat } from '@/components/pieces'
import { PublicPage } from '@/components/public-page'
import { Breakdown, CallsPerDay } from '@/components/usage-charts'
import { formatTime } from '@/lib/text'

export const metadata: Metadata = { title: 'Usage' }
// Read when the site is built: `pnpm t3n stats` writes the file, and the next build publishes it.
export const dynamic = 'force-static'

async function snapshot(): Promise<UsageSnapshot | null> {
  try {
    return JSON.parse(await readFile(join(process.cwd(), 'public/t3n-usage.json'), 'utf8'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

const sum = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0)
const n = (v: number) => v.toLocaleString('en-GB')
const ACTIONS: Record<string, string> = {
  safe_llm_call: 'Asked a model',
  scan: 'Scanned code',
  guard_action: 'Payment requests',
  resolve_action: 'Approval decisions',
  safe_chat: 'Chats with a model',
  link_payment: 'Payment links paid',
  payout: 'Payroll lines paid',
  id_proof: 'Identity proofs',
  schedule_set: 'Schedules saved',
  schedule_delete: 'Schedules deleted',
  card_spend: 'Card spends',
  card_settle: 'Card spends paid',
  card_deposit: 'Card account deposits',
  card_set: 'Cards saved',
}

export default async function UsagePage() {
  const s = await snapshot()
  return (
    <PublicPage label="Usage" title="How much the guards are used" lead="Totals only. No account, no text and no amount is published here.">
      {!s?.calls ? (
        <Card title="No figures yet">
          <Empty title="Nobody has used the gateway so far">Numbers appear here after the contract is live on the T3N testnet.</Empty>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            <Stat icon={<UsersIcon />} label="Accounts" value={n(s.users)} hint="Different T3N identities (DIDs)" />
            <Stat icon={<ZapIcon />} label="Calls" value={n(s.calls)} hint="To all three guards" />
            <Stat icon={<MessageSquareLockIcon />} label="Values hidden" value={n(sum(s.redactions))} hint="Before a model was asked" />
          </div>
          <Card title="Calls per day">
            <CallsPerDay days={s.by_day} />
          </Card>
          <div className="grid items-start gap-6 md:grid-cols-3">
            <Card title="What was used">
              <Breakdown
                counts={Object.fromEntries(Object.entries(s.by_action).map(([k, v]) => [ACTIONS[k] ?? k, v]))}
                empty="Nothing yet"
              />
            </Card>
            <Card title="Hidden from models">
              <Breakdown counts={s.redactions} empty="Nothing yet" />
            </Card>
            <Card title="Found in code">
              <Breakdown counts={s.findings} empty="Nothing yet" />
            </Card>
          </div>
          <p className="text-xs text-muted-foreground">Updated {formatTime(Date.parse(s.generated_at) / 1000)} UTC.</p>
        </>
      )}
      <Banner tone="info">
        Each account pays its calls from its own T3N credits. We cannot see those balances, so credits are not counted here. Terminal 3 can
        check them on its network.
      </Banner>
    </PublicPage>
  )
}
