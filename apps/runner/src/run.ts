import type { Call } from '@thrue/t3n/call'
import { toGatewayError } from '@thrue/t3n/call'

export type Run = { schedule_id: string; due_at: number; request_id: string; decision: string; reason: string }
export type OwnerResult = { owner: string; runs: Run[]; still_due: number; error?: string }

/** Calls run-due again while it reports more due runs, at most this often per owner and tick. */
export const MAX_ROUNDS = 3

const DID = /^did:t3n:[0-9a-f]{40}$/

export function owners(list: string | undefined): string[] {
  const dids = (list ?? '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
  const bad = dids.filter(d => !DID.test(d))
  if (bad.length) throw new Error(`OWNER_DIDS has entries that are not did:t3n: addresses: ${bad.length}`)
  return [...new Set(dids)]
}

/**
 * Asks for what is due, owner by owner. One owner's failure (no grant, no credit) does not stop the others. The
 * runner only asks: the contract decides every run and records it, so a repeated or late tick changes nothing.
 */
export async function runAll(callFor: (owner: string) => Call, list: readonly string[]): Promise<OwnerResult[]> {
  const results: OwnerResult[] = []
  for (const owner of list) {
    const result: OwnerResult = { owner, runs: [], still_due: 0 }
    try {
      const call = callFor(owner)
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const r = await call<{ runs: Run[]; still_due: number }>('run-due', {})
        result.runs.push(...r.runs)
        result.still_due = r.still_due
        if (!r.still_due || !r.runs.length) break
      }
    } catch (e) {
      result.error = toGatewayError(e).code
    }
    results.push(result)
  }
  return results
}

/** How a sponsored user (someone who signed in to the web app, without a T3N account) is named among the owners. */
export const SPONSORED = 'user:'

/** The sponsored users with something due. Only the sponsor agent may ask; the contract names ids, nothing else. */
export async function dueUsers(call: Call): Promise<string[]> {
  const r = await call<{ users: string[] }>('due-users', {})
  return r.users.map(u => `${SPONSORED}${u}`)
}

/** The sponsor's own call, made for one sponsored user. */
export const forUser =
  (call: Call, user: string): Call =>
  (fn, input) =>
    call(fn, { ...input, for_user: user })

/** One log line per owner, without amounts or counterparties. */
export function summary(r: OwnerResult): string {
  const by: Record<string, number> = {}
  for (const run of r.runs) by[run.decision] = (by[run.decision] ?? 0) + 1
  const decided = Object.entries(by)
    .map(([d, n]) => `${d}=${n}`)
    .join(' ')
  return `${r.owner}: ${r.error ? `error ${r.error}` : `${r.runs.length} runs ${decided}`.trim()}${r.still_due ? `, ${r.still_due} still due` : ''}`
}
