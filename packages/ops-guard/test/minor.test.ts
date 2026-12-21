import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decimalsOf, fromMinor, toMinor } from '../src/index.ts'

test('amounts become exact minor units', () => {
  assert.equal(toMinor('12.5', 2), 1250)
  assert.equal(toMinor('1.13', 2), 113)
  assert.equal(toMinor('1250000', 0), 1250000)
  for (const bad of ['', '0', '-1', '1e3', '1,000', '1.234', '99999999999999999']) assert.throws(() => toMinor(bad, 2), bad)
})

test('minor units are shown as they were entered', () => {
  for (const [currency, amount] of [
    ['USD', '0.05'],
    ['USDC', '1.250000'],
    ['JPY', '900'],
  ] as const)
    assert.equal(fromMinor(toMinor(amount, decimalsOf(currency)), decimalsOf(currency)), amount)
})
