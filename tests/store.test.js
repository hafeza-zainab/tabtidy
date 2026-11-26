import test from 'node:test'
import assert from 'node:assert/strict'
import { addCustomer, addEntry, clearAllData, findCustomers, getSettings, listEntries, mergeCustomers } from '../src/ledger/store.js'
import { loadSampleData } from '../src/ledger/samples.js'

function resetStore() {
  const values = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
  })
  globalThis.CustomEvent ??= class CustomEvent extends Event {
    constructor(name, options = {}) { super(name, options); this.detail = options.detail }
  }
  globalThis.window = { dispatchEvent() {} }
}

test('merging customers moves entries, preserves the original snapshot, and keeps the source name as an alias', () => {
  resetStore()
  const source = addCustomer({ id: 'source', name: 'maria lopez', aliases: ['maria'] })
  addCustomer({ id: 'target', name: 'Maria Santos' })
  addEntry({ id: 'entry-1', type: 'sale', customerId: source.id, amountMinor: 1200, paidMinor: 0, currency: 'USD' })

  const result = mergeCustomers(source.id, 'target')
  const [entry] = listEntries()
  const customers = findCustomers()
  assert.equal(result.entriesMoved, 1)
  assert.equal(entry.customerId, 'target')
  assert.equal(entry.history.length, 1)
  assert.equal(entry.history[0].snapshot.customerId, 'source')
  assert.deepEqual(customers.map((customer) => customer.id), ['target'])
  assert.ok(customers[0].aliases.includes('maria lopez'))
  assert.ok(customers[0].aliases.includes('maria'))
})

test('sample loader creates fake USD and EUR data once and clearAllData resets the store', () => {
  resetStore()
  const first = loadSampleData()
  const second = loadSampleData()
  const entries = listEntries()
  assert.equal(first.customersAdded, 3)
  assert.equal(first.entriesAdded, 6)
  assert.equal(second.customersAdded, 0)
  assert.equal(second.entriesAdded, 0)
  assert.deepEqual([...new Set(entries.map((entry) => entry.currency))].sort(), ['EUR', 'USD'])
  assert.ok(entries.every((entry) => entry.note.startsWith('Sample only · fictional')))

  clearAllData()
  assert.equal(listEntries().length, 0)
  assert.equal(findCustomers().length, 0)
  assert.equal(getSettings().privateMode, false)
})
