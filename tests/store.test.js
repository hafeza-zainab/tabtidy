import test from 'node:test'
import assert from 'node:assert/strict'
import { addCustomer, addEntry, findCustomers, listEntries, mergeCustomers } from '../src/ledger/store.js'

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
