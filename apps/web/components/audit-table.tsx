import type { AuditEntry, Count } from '@thrue/t3n/audit'
import { Empty } from '@/components/pieces'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatTime, label } from '@/lib/text'

const ACTION: Record<AuditEntry['action'], string> = {
  safe_llm_call: 'Asked a model',
  safe_chat: 'Chatted with a model',
  scan: 'Scanned code',
  guard_action: 'Payment request',
  resolve_action: 'Approval decision',
  link_payment: 'Payment link paid',
  payout: 'Payroll line paid',
  id_proof: 'Identity proof made',
  schedule_set: 'Schedule saved',
  schedule_delete: 'Schedule deleted',
  card_program: 'Card account set',
  card_set: 'Card saved',
  card_spend: 'Card spend',
  card_resolve: 'Card spend decision',
  card_settle: 'Card spend paid',
  card_deposit: 'Card account deposit',
  card_withdrawal: 'Card account withdrawal',
}
// a payment decision says what it was for, from contract 0.9.4 on
const PURPOSE: Record<string, string> = { payroll: 'Payroll run', invoice: 'Invoice payment', agent: 'Agent payment' }
const actionOf = (e: AuditEntry) =>
  (e.action === 'guard_action' || e.action === 'resolve_action') && e.purpose && PURPOSE[e.purpose]
    ? `${PURPOSE[e.purpose]}${e.action === 'resolve_action' ? ': your decision' : ''}`
    : (ACTION[e.action] ?? label(e.action))
const TONE: Record<string, 'ok' | 'warn' | 'neutral'> = {
  ok: 'ok',
  allowed: 'ok',
  approved: 'ok',
  approval_required: 'warn',
  denied: 'neutral',
  rejected: 'neutral',
  expired: 'neutral',
  paid: 'ok',
  outside_terms: 'warn',
  issued: 'ok',
  created: 'ok',
  updated: 'ok',
  deleted: 'neutral',
  authorized: 'ok',
  pending_approval: 'warn',
  settled: 'ok',
  declined: 'neutral',
  voided: 'neutral',
  counted: 'ok',
  closed: 'neutral',
}

export function Counts({ counts }: { counts: Count[] }) {
  if (!counts.length) return <span className="text-muted-foreground">–</span>
  return (
    <span className="flex flex-wrap gap-1.5">
      {counts.map(c => (
        <Badge key={c.type} tone="info" className="font-mono">
          {c.type} {c.count}
        </Badge>
      ))}
    </span>
  )
}

export function AuditTable({ entries }: { entries: AuditEntry[] | undefined }) {
  if (!entries) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (!entries.length) return <Empty title="Nothing yet">Your calls to the guards will show up here.</Empty>
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Time (UTC)</TableHead>
          <TableHead>Action</TableHead>
          <TableHead>Result</TableHead>
          <TableHead>Found</TableHead>
          <TableHead>By</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map(e => (
          <TableRow key={e.audit_ref}>
            <TableCell className="whitespace-nowrap text-muted-foreground">{formatTime(e.at)}</TableCell>
            <TableCell>
              <span className="whitespace-nowrap">{actionOf(e)}</span>
              {e.provider && (
                <span className="block text-xs break-all text-muted-foreground">{[e.provider, e.model].filter(Boolean).join(' · ')}</span>
              )}
            </TableCell>
            <TableCell>
              <Badge tone={TONE[e.outcome] ?? 'bad'}>{label(e.outcome)}</Badge>
            </TableCell>
            <TableCell>
              <Counts counts={e.counts} />
            </TableCell>
            <TableCell className="text-muted-foreground">{e.agent ? 'Agent' : 'You'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
