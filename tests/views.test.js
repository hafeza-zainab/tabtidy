import test from 'node:test'
import assert from 'node:assert/strict'
import { renderView } from '../src/views/index.js'
import { displayName } from '../src/ui/names.js'
import { renderLogView } from '../src/views/log.js'

const savedState = (overrides = {}) => ({
  version: 1,
  entries: [],
  customers: [],
  settings: { defaultCurrency: 'USD', privateMode: false, locale: 'en-US' },
  ...overrides,
})

function setStoredState(state) {
  const values = new Map([['tabtidy.data', JSON.stringify(state)]])
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => values.get(key) ?? null },
  })
}

test('ledger and people show helpful empty states without entries or customers', () => {
  setStoredState(savedState())

  assert.match(renderView('ledger'), /Nothing in the ledger yet/)
  assert.match(renderView('people'), /Your customer list is just getting started/)
})

test('Log exposes the production-safe prepared sample result and guided demo entry point', () => {
  setStoredState(savedState())
  const html = renderLogView()
  assert.match(html, /Watch the 2\.5-minute demo/)
  assert.match(html, /Use prepared sample result/)
  assert.match(html, /data-tour="note-input"/)
})

test('customer display names use title case without changing stored names', () => {
  assert.equal(displayName('maria santos'), 'Maria Santos')
  assert.equal(displayName("mARIA o'NEIL"), "Maria O'Neil")
})

test('settings exposes the Private mode toggle and disables cloud test when enabled', () => {
  setStoredState(savedState({ settings: { defaultCurrency: 'USD', privateMode: true, locale: 'en-US' } }))
  const settings = renderView('settings')
  assert.match(settings, /id="private-mode-toggle" type="checkbox" data-tour="private-mode-toggle" checked/)
  assert.match(settings, /id="gemini-test" type="button" disabled/)
  assert.match(settings, /Cloud test disabled while Private mode is on/)
})

test('ledger totals and people balances remain grouped by currency', () => {
  setStoredState(savedState({
    customers: [{ id: 'c1', name: 'Maria Santos', aliases: [] }],
    entries: [
      { id: 'usd-sale', type: 'sale', date: '2026-11-26', createdAt: '', customerId: 'c1', amountMinor: 3000, paidMinor: 1000, currency: 'USD', note: 'Dollar sale' },
      { id: 'eur-sale', type: 'sale', date: '2026-11-25', createdAt: '', customerId: 'c1', amountMinor: 1000, paidMinor: 0, currency: 'EUR', note: 'Euro sale' },
    ],
  }))

  const ledger = renderView('ledger')
  const people = renderView('people')
  assert.match(ledger, /USD/)
  assert.match(ledger, /EUR/)
  assert.match(ledger, /\$30\.00/)
  assert.match(ledger, /€10\.00/)
  assert.match(people, /\$20\.00/)
  assert.match(people, /€10\.00/)
  assert.doesNotMatch(people, /\$30\.00|€30\.00/)
})
