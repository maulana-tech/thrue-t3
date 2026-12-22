import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Call } from '@thrue/t3n/call'
import { dueUsers, forUser, MAX_ROUNDS, owners, runAll, summary } from '../src/run.ts'

const A = `did:t3n:${'a'.repeat(40)}`
const B = `did:t3n:${'b'.repeat(40)}`
const run = (decision: string) => ({ schedule_id: 's', due_at: 1, request_id: `sch-s-${Math.random()}`, decision, reason: 'r' })

test('owners are checked and deduplicated', () => {
  assert.deepEqual(owners(` ${A.toUpperCase().replace('DID:T3N:', 'did:t3n:')}, ${B},${A}, `), [A, B])
  assert.deepEqual(owners(undefined), [])
  assert.throws(() => owners('did:t3n:xyz'))
})

test('runs until nothing is due, and one owner failing does not stop the next', async () => {
  const replies = [
    { runs: [run('allowed'), run('approval_required')], still_due: 1 },
    { runs: [run('allowed')], still_due: 0 },
  ]
  const callFor = (owner: string): Call =>
    (async (fn: string) => {
      assert.equal(fn, 'run-due')
      if (owner === A) throw Object.assign(new Error('x'), { reason: 'insufficient_credit' })
      return replies.shift()
    }) as Call
  const [a, b] = await runAll(callFor, [A, B])
  assert.equal(a?.error, 'insufficient_credit')
  assert.equal(b?.runs.length, 3)
  assert.equal(summary(b!), `${B}: 3 runs allowed=2 approval_required=1`)
  assert.equal(summary(a!), `${A}: error insufficient_credit`)
})

test('a runner that keeps finding due runs stops after a few rounds', async () => {
  let calls = 0
  const call = (async () => {
    calls++
    return { runs: [run('allowed')], still_due: 5 }
  }) as Call
  const [r] = await runAll(() => call, [A])
  assert.equal(calls, MAX_ROUNDS)
  assert.match(summary(r!), /5 still due/)
})

test('sponsored users are asked for by the sponsor, each with their own id', async () => {
  const sent: [string, unknown][] = []
  const self = (async (fn: string, input: unknown) => {
    sent.push([fn, input])
    return fn === 'due-users' ? { users: ['c'.repeat(40)] } : { runs: [], still_due: 0 }
  }) as Call
  const list = await dueUsers(self)
  assert.deepEqual(list, [`user:${'c'.repeat(40)}`])
  await forUser(self, 'c'.repeat(40))('run-due', {})
  assert.deepEqual(sent[1], ['run-due', { for_user: 'c'.repeat(40) }])
})
