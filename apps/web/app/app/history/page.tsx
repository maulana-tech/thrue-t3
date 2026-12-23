'use client'
import { type AuditEntry, history } from '@thrue/t3n/audit'
import { useCallback, useState } from 'react'
import { AuditTable } from '@/components/audit-table'
import { useAction, useLoad } from '@/components/form'
import { Banner, Card, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Button } from '@/components/ui/button'

export default function HistoryPage() {
  const { call } = useSession()
  const [older, setOlder] = useState<{ entries: AuditEntry[]; next: string | null } | null>(null)
  const first = useLoad(useCallback(() => history(call, { limit: 25 }), [call]))
  const next = older ? older.next : first.data?.next_cursor
  const more = useAction(async (cursor: string) => {
    const page = await history(call, { limit: 25, cursor })
    setOlder(o => ({ entries: [...(o?.entries ?? []), ...page.entries], next: page.next_cursor }))
  })
  const entries = first.data && [...first.data.entries, ...(older?.entries ?? [])]
  const error = first.error ?? more.error
  return (
    <>
      <PageHeader label="Account" title="Every call, without its content">
        Entries hold the time, the result and what kind of values were found. They never hold the values.
      </PageHeader>
      {error && <Banner tone="bad">{error}</Banner>}
      <Card title="History" flush={!!entries?.length}>
        <AuditTable entries={entries} />
        {next && (
          <div className="border-t p-4">
            <Button variant="outline" size="sm" disabled={more.pending} onClick={() => more.start(next)}>
              {more.pending ? 'Loading…' : 'Show older'}
            </Button>
          </div>
        )}
      </Card>
    </>
  )
}
