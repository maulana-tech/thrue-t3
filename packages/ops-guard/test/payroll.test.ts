import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsePayroll } from '../src/index.ts'

test('a payroll file is read row by row, with what is wrong', () => {
  const csv = '\uFEFFcounterparty,amount\r\n0xA, 2500.00\n"0x,B";1 000.5\n\n0xC,abc\n,5\n0xD\t7,1\n'
  assert.deepEqual(parsePayroll(csv, 'USD'), [
    { row: 2, counterparty: '0xA', amount: '2500.00', amount_minor: 250000 },
    { row: 3, counterparty: '0x,B', amount: '1 000.5', amount_minor: 100050 },
    { row: 5, counterparty: '0xC', amount: 'abc', error: 'Not an amount with at most 2 decimals' },
    { row: 6, counterparty: '', amount: '5', error: 'needs a counterparty of up to 128 characters' },
    { row: 7, counterparty: '0xD', amount: '7', error: 'has more than two columns' },
  ])
  assert.equal(parsePayroll('0xa,5', 'JPY')[0]?.amount_minor, 5, 'no header is fine')
})
