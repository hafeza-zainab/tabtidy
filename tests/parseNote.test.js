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
  let preview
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
    onCloudPreview: async (value) => { preview = value; return true },
  })

  assert.equal(calls.length, 2)
  assert.equal(calls[0].mode, 'ONLY_ON_DEVICE')
  assert.equal(calls[1].mode, 'ONLY_IN_CLOUD')
  assert.match(calls[0].prompt, /Customer A/)
  assert.doesNotMatch(calls[0].prompt, /Maria/i)
  assert.equal(preview.text, calls[1].prompt)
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

test('drops empty or amount-less noise while preserving valid transactions', () => {
  const result = validateTransactions({
    transactions: [
      {},
      basicTransaction({ totalAmount: null, items: [] }),
      basicTransaction({ totalAmount: 0, items: [] }),
      basicTransaction({ totalAmount: 39, items: [{ name: 'candles', quantity: 3, unit: 'each', unitPrice: 13 }], dueDate: '2026-11-27' }),
    ],
  })

  assert.equal(result.length, 1)
  assert.equal(result[0].amountMinor, 3900)
  assert.equal(result[0].dueDate, '2026-11-27')
})

test('rejects a response when only empty or amount-less noise remains', () => {
  assert.throws(() => validateTransactions({
    transactions: [{}, basicTransaction({ totalAmount: null, items: [] }), basicTransaction({ totalAmount: 0, items: [] })],
  }), (error) => error instanceof ParseValidationError && /No usable transactions/.test(error.message))
})

test('prompt teaches due dates, received partial payments, and expenses; parses single events locally', async () => {
  const outputs = [
    basicTransaction({ totalAmount: 39, amountPaid: 0, dueDate: '2026-11-27', items: [{ name: 'candles', quantity: 3, unit: 'each', unitPrice: 13 }] }),
    basicTransaction({ totalAmount: 20, amountPaid: 8, dueDate: '2026-11-27', items: [{ name: 'mugs', quantity: 2, unit: 'each', unitPrice: 10 }] }),
    basicTransaction({ type: 'expense', customerName: null, totalAmount: 14, amountPaid: null, dueDate: null, items: [{ name: 'packaging', quantity: 1, unit: 'purchase', unitPrice: 14 }] }),
  ]
  const prompts = []
  for (const [index, note] of [
    'Sold 3 candles for $39; pay Friday.',
    'Sold 2 mugs for $20; received $8 now, rest Friday.',
    'Bought packaging for $14.',
  ].entries()) {
    const result = await parseNote(note, {
      today: '2026-11-26',
      runModel: async ({ prompt, mode }) => {
        prompts.push(prompt)
        assert.equal(mode, 'ONLY_ON_DEVICE')
        return { text: JSON.stringify({ transactions: [outputs[index]] }), source: 'on-device' }
      },
    })
    assert.equal(result.transactions.length, 1)
    assert.equal(result.escalated, false)
  }
  assert.match(prompts[0], /Most notes describe exactly one transaction/)
  assert.match(prompts[0], /promised future payment belongs in the sale transaction as dueDate/)
  assert.match(prompts[0], /only when money was actually received/)
  assert.match(prompts[0], /Bought packaging for \$14/)
  assert.match(prompts[0], /paid \$8 now/)
})

test('maps App Check, 401, and 403 failures to distinct user messages', () => {
  assert.match(toAIErrorMessage(new Error('App Check token is invalid')), /App Check rejected/)
  assert.match(toAIErrorMessage({ status: 401, message: 'Unauthorized' }), /401 \(unauthorized\)/)
  assert.match(toAIErrorMessage({ status: 403, message: 'Forbidden' }), /403 \(forbidden\)/)
})

test('does not make a cloud request after on-device failure until preview approval', async () => {
  let calls = 0
  await assert.rejects(() => parseNote('Sold one candle.', {
    runModel: async () => {
      calls += 1
      throw Object.assign(new Error('App Check token is invalid'), { status: 403 })
    },
  }), (error) => {
    assert.match(error.message, /needs your approval/)
    assert.match(error.reasons[0], /App Check token is invalid/)
    return true
  })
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

test('requires approval before cloud when on-device inference is unavailable', async () => {
  const calls = []
  const result = await parseNote('Sold 2 cups to Maria 555-123-4567, account ABCD12345678, email maria@example.com.', {
    customers: [],
    runModel: async (request) => {
      calls.push(request)
      if (request.mode === 'ONLY_ON_DEVICE') throw new Error('Prompt API model unavailable')
      return {
        text: JSON.stringify({ transactions: [basicTransaction({ customerName: 'Customer A' })] }),
        source: 'cloud',
        ms: 3,
      }
    },
    onCloudPreview: async ({ text }) => {
      assert.match(text, /Customer A/)
      assert.doesNotMatch(text, /Maria|555-123-4567|ABCD12345678|maria@example\.com/i)
      return true
    },
  })
  assert.equal(calls.length, 2)
  assert.equal(calls[0].mode, 'ONLY_ON_DEVICE')
  assert.equal(calls[1].mode, 'ONLY_IN_CLOUD')
  assert.equal(result.escalated, true)
})

test('does not make a cloud call without an explicit preview approval callback', async () => {
  const calls = []
  await assert.rejects(() => parseNote('Sold one candle to Maria.', {
    customers: [],
    runModel: async (request) => {
      calls.push(request)
      throw new Error('On-device model unavailable')
    },
  }), /needs your approval/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].mode, 'ONLY_ON_DEVICE')
})

test('does not make a cloud call when the user declines the preview', async () => {
  const calls = []
  const result = await parseNote('Sold one candle to Maria.', {
    runModel: async (request) => {
      calls.push(request)
      throw new Error('On-device model unavailable')
    },
    onCloudPreview: async () => false,
  })
  assert.equal(calls.length, 1)
  assert.equal(result.cancelled, true)
  assert.equal(result.source, 'none')
})

test('Private mode stops after an invalid on-device parse without opening or sending a cloud retry', async () => {
  const calls = []
  await assert.rejects(() => parseNote('sold 2 candles, $20', {
    privateMode: true,
    runModel: async (request) => {
      calls.push(request)
      return { text: JSON.stringify({ transactions: [basicTransaction({ type: 'transfer' })] }), source: 'on-device' }
    },
    onCloudPreview: async () => { throw new Error('Cloud preview should not open in Private mode.') },
  }), /Private mode is on, so no cloud request was sent/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].mode, 'ONLY_ON_DEVICE')
})
