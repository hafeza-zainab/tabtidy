import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAggregateSummaryPrompt, calculateReports } from '../src/reports/data.js'
import { writeAggregateSummary } from '../src/views/reports.js'

const customers = [
  { id: 'c1', name: 'Secret Customer Maria', aliases: [] },
  { id: 'c2', name: 'Second Customer', aliases: [] },
]

const entries = [
  { id: 'usd-sale', type: 'sale', date: '2026-11-25', createdAt: '', customerId: 'c1', amountMinor: 5000, paidMinor: 1000, currency: 'USD', note: 'private customer note', items: [{ name: 'private candle name', quantity: 2, unit: 'each', unitPriceMinor: 2500 }] },
  { id: 'usd-payment', type: 'payment', date: '2026-11-25', createdAt: '', customerId: 'c1', amountMinor: 500, paidMinor: 0, currency: 'USD', note: '', items: [] },
  { id: 'usd-expense', type: 'expense', date: '2026-11-24', createdAt: '', customerId: null, amountMinor: 800, paidMinor: 800, currency: 'USD', note: '', items: [] },
  { id: 'usd-refund', type: 'refund', date: '2026-11-24', createdAt: '', customerId: 'c1', amountMinor: 200, paidMinor: 0, currency: 'USD', note: '', items: [] },
  { id: 'eur-sale', type: 'sale', date: '2026-11-26', createdAt: '', customerId: 'c2', amountMinor: 2000, paidMinor: 0, currency: 'EUR', note: '', items: [{ name: 'private euro item', quantity: 1, unit: 'each', unitPriceMinor: 2000 }] },
]

test('reports calculate week and month totals, balances, and item ranks per currency', () => {
  const reports = calculateReports(entries, customers, '2026-11-26')
  assert.deepEqual(reports.week.map(({ currency, salesMinor, paymentsReceivedMinor, expensesMinor, refundsMinor, netMinor }) => ({ currency, salesMinor, paymentsReceivedMinor, expensesMinor, refundsMinor, netMinor })), [
    { currency: 'EUR', salesMinor: 2000, paymentsReceivedMinor: 0, expensesMinor: 0, refundsMinor: 0, netMinor: 2000 },
    { currency: 'USD', salesMinor: 5000, paymentsReceivedMinor: 1500, expensesMinor: 800, refundsMinor: 200, netMinor: 4000 },
  ])
  assert.deepEqual(reports.month, reports.week)
  assert.deepEqual(reports.topOwes.map(({ customerName, currency, balanceMinor }) => ({ customerName, currency, balanceMinor })), [
    { customerName: 'Second Customer', currency: 'EUR', balanceMinor: 2000 },
    { customerName: 'Secret Customer Maria', currency: 'USD', balanceMinor: 3300 },
  ])
  assert.deepEqual(reports.topItemsByQuantity.map(({ currency, quantity }) => ({ currency, quantity })), [
    { currency: 'EUR', quantity: 1 }, { currency: 'USD', quantity: 2 },
  ])
})

test('aggregate prompt excludes customer, item, and note text', () => {
  const prompt = buildAggregateSummaryPrompt(calculateReports(entries, customers, '2026-11-26'))
  assert.match(prompt, /USD/)
  assert.match(prompt, /EUR/)
  assert.doesNotMatch(prompt, /Secret Customer|Second Customer|private candle name|private euro item|private customer note/)
})

test('Report summary waits for the privacy preview, and does not call cloud after decline or in Private mode', async () => {
  const reports = calculateReports(entries, customers, '2026-11-26')
  let modelCalls = 0
  const declined = await writeAggregateSummary(reports, {
    requestCloudApproval: async ({ text }) => {
      assert.doesNotMatch(text, /Secret Customer|private candle name|private customer note/)
      return false
    },
    runModel: async () => { modelCalls += 1 },
  })
  assert.equal(declined.cancelled, true)
  assert.equal(modelCalls, 0)

  const sent = await writeAggregateSummary(reports, {
    requestCloudApproval: async () => true,
    runModel: async ({ prompt, mode }) => {
      modelCalls += 1
      assert.match(prompt, /Write a short plain-English business summary/)
      assert.equal(mode, 'ONLY_IN_CLOUD')
      return { text: 'Sales exceeded expenses this week.' }
    },
  })
  assert.equal(sent.text, 'Sales exceeded expenses this week.')
  assert.equal(modelCalls, 1)

  modelCalls = 0
  let previews = 0
  const privateResult = await writeAggregateSummary(reports, {
    privateMode: true,
    requestCloudApproval: async () => { previews += 1; return true },
    runModel: async () => { modelCalls += 1 },
  })
  assert.equal(privateResult.blocked, true)
  assert.equal(previews, 0)
  assert.equal(modelCalls, 0)
})

test('empty reports render their empty states and disable the cloud summary button', async () => {
  const values = new Map([['tabtidy.data', JSON.stringify({ version: 1, entries: [], customers: [], settings: { defaultCurrency: 'USD', privateMode: false, locale: 'en-US' } })]])
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key) => values.get(key) ?? null } })
  const { renderView } = await import('../src/views/index.js')
  const html = renderView('reports')
  assert.match(html, /No activity in this period yet/)
  assert.match(html, /No outstanding customer balances yet/)
  assert.match(html, /Add sales with line items/)
  assert.match(html, /id="write-report-summary"[^>]*disabled/)
})
