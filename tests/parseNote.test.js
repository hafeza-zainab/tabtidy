import test from 'node:test'
import assert from 'node:assert/strict'
import { parseNote, ParseValidationError, prepareCloudRetry, validateTransactions } from '../src/ai/parseNote.js'
import { toAIErrorMessage } from '../src/ai/errors.js'

const basicTransaction = (overrides = {}) => ({
  type: 'sale',
  customerName: 'Maria',
  items: [{ name: 'candles', quantity: 2, unit: 'each', unitPrice: 6.17 }],
  totalAmount: 12.34,
  currency: null,
  amountPaid: 0,
  dueDate: null,
  ambiguities: [],
  ...overrides,
})

test('validates structured output, resolves aliases, and converts default-currency amounts', async () => {
  const result = await parseNote('Sold candles to Maria for $12.34.', {
    today: '2026-11-26',
    customers: [{ id: 'customer-maria', name: 'Maria Santos', aliases: ['Maria'] }],
    runModel: async () => ({
      text: JSON.stringify({ transactions: [basicTransaction()] }),
      source: 'on-device',
      ms: 11,
    }),
  })

  assert.equal(result.source, 'on-device')
  assert.equal(result.escalated, false)
  assert.equal(result.transactions[0].customerId, 'customer-maria')
  assert.equal(result.transactions[0].amountMinor, 1234)
  assert.equal(result.transactions[0].items[0].unitPriceMinor, 617)
  assert.equal(result.transactions[0].currency, 'USD')
  assert.equal(result.transactions[0].currencyWasDefaulted, true)
  assert.doesNotMatch(result.transactions[0].customerName, /Customer A/)
})

test('retries an invalid first response with one redacted cloud request', async () => {
  const calls = []
  const result = await parseNote('Sold 3 candles to Maria, $36.', {
    today: '2026-11-26',
    customers: [{ id: 'customer-maria', name: 'Maria Santos', aliases: ['Maria'] }],
    runModel: async (request) => {
      calls.push(request)
      const transaction = calls.length === 1
        ? basicTransaction({ type: 'transfer' })
        : basicTransaction({ customerName: 'Customer A', totalAmount: 36, items: [{ name: 'candles', quantity: 3, unit: 'each', unitPrice: 12 }] })
      return {
        text: JSON.stringify({ transactions: [transaction] }),
        source: calls.length === 1 ? 'on-device' : 'cloud',
        ms: 8,
      }
    },
  })

  assert.equal(calls.length, 2)
  assert.equal(calls[0].mode, 'PREFER_ON_DEVICE')
  assert.equal(calls[1].mode, 'ONLY_IN_CLOUD')
  assert.match(calls[0].prompt, /Customer A/)
  assert.doesNotMatch(calls[0].prompt, /Maria/i)
  assert.match(calls[1].prompt, /Customer A/)
  assert.doesNotMatch(calls[1].prompt, /Maria/i)
  assert.equal(result.escalated, true)
  assert.equal(result.source, 'cloud')
  assert.deepEqual(result.reasons, ['transaction 1 has an unsupported type'])
  assert.equal(result.transactions[0].customerName, 'Maria Santos')
  assert.equal(result.transactions[0].amountMinor, 3600)
  assert.equal(result.ms, 16)
})

test('flags a customer alias that matches more than one saved person', () => {
  const [transaction] = validateTransactions({
    transactions: [basicTransaction()],
  }, {
    customers: [
      { id: 'one', name: 'Maria Santos', aliases: ['Maria'] },
      { id: 'two', name: 'Maria Lopez', aliases: ['Maria'] },
    ],
  })

  assert.equal(transaction.customerId, null)
  assert.ok(transaction.ambiguities.some((reason) => reason.includes('More than one saved customer')))
})

test('rejects invalid dates, unsupported currencies, and non-positive amounts', () => {
  assert.throws(() => validateTransactions({
    transactions: [basicTransaction({
      totalAmount: -1,
      currency: 'ZZZ',
      dueDate: '2026-02-30',
    })],
  }), (error) => {
    assert.ok(error instanceof ParseValidationError)
    assert.match(error.message, /positive number/)
    assert.match(error.message, /ISO 4217/)
    assert.match(error.message, /real YYYY-MM-DD date/)
    return true
  })
})

test('maps App Check, 401, and 403 failures to distinct user messages', () => {
  assert.match(toAIErrorMessage(new Error('App Check token is invalid')), /App Check rejected/)
  assert.match(toAIErrorMessage({ status: 401, message: 'Unauthorized' }), /401 \(unauthorized\)/)
  assert.match(toAIErrorMessage({ status: 403, message: 'Forbidden' }), /403 \(forbidden\)/)
})

test('does not retry when the first model request itself fails', async () => {
  let calls = 0
  await assert.rejects(() => parseNote('Sold one candle.', {
    runModel: async () => {
      calls += 1
      throw Object.assign(new Error('App Check token is invalid'), { status: 403 })
    },
  }), /App Check token is invalid/)
  assert.equal(calls, 1)
})

test('uses unique alphabetic customer placeholders beyond 26 customers', async () => {
  const customers = Array.from({ length: 28 }, (_value, index) => ({
    id: `customer-${index}`,
    name: `Seller ${index}`,
    aliases: [],
  }))
  const { note, placeholderToName } = prepareCloudRetry(
    'Sale to Seller 26 and Seller 27',
    customers,
  )
  assert.equal(note, 'Sale to Customer AA and Customer AB')
  assert.equal(placeholderToName['Customer AA'], 'Seller 26')
  assert.equal(placeholderToName['Customer AB'], 'Seller 27')
})
