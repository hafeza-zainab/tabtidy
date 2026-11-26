const STORAGE_KEY = 'tabtidy.data'
export const SCHEMA_VERSION = 1

const defaultState = () => ({
  version: SCHEMA_VERSION,
  entries: [],
  customers: [],
  settings: { defaultCurrency: 'USD', privateMode: false, locale: 'en-US' },
})

const clone = (value) => structuredClone(value)
const now = () => new Date().toISOString()
const makeId = () => globalThis.crypto?.randomUUID?.() ?? `tt-${Date.now()}-${Math.random().toString(36).slice(2)}`

function getStorage() {
  if (typeof localStorage === 'undefined') throw new Error('TabTidy storage is only available in a browser.')
  return localStorage
}

function migrate(state) {
  let next = state ?? defaultState()
  let version = Number(next.version ?? 0)

  // Add future schema upgrades here as [version, migrate] steps.
  const migrations = new Map([
    [1, (old) => ({ ...defaultState(), ...old, version: 1 })],
  ])
  while (version < SCHEMA_VERSION) {
    const upgrade = migrations.get(version + 1)
    if (!upgrade) throw new Error(`No migration is available for data version ${version}.`)
    next = upgrade(next)
    version = next.version
  }
  if (version > SCHEMA_VERSION) throw new Error('This TabTidy data was created by a newer version of the app.')
  return {
    ...defaultState(),
    ...next,
    entries: Array.isArray(next.entries) ? next.entries : [],
    customers: Array.isArray(next.customers) ? next.customers : [],
    settings: { ...defaultState().settings, ...(next.settings ?? {}) },
    version: SCHEMA_VERSION,
  }
}

function readState() {
  const raw = getStorage().getItem(STORAGE_KEY)
  if (!raw) return defaultState()
  try {
    const state = migrate(JSON.parse(raw))
    if (Number(JSON.parse(raw).version ?? 0) !== SCHEMA_VERSION) writeState(state)
    return state
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('Saved TabTidy data could not be read. Export or clear the damaged browser data before continuing.')
    throw error
  }
}

function writeState(state) {
  const next = migrate(state)
  getStorage().setItem(STORAGE_KEY, JSON.stringify(next))
  window.dispatchEvent(new CustomEvent('tabtidy:data-change'))
  return next
}

function requireNonNegativeMinor(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(`${field} must be a non-negative integer in minor units.`)
}

export function addEntry(entry) {
  if (!entry || !['sale', 'payment', 'expense', 'refund'].includes(entry.type)) {
    throw new TypeError('Entry type must be sale, payment, expense, or refund.')
  }
  requireNonNegativeMinor(entry.amountMinor, 'amountMinor')
  requireNonNegativeMinor(entry.paidMinor ?? 0, 'paidMinor')
  if (!/^[A-Z]{3}$/.test(entry.currency ?? '')) throw new TypeError('Entry currency must be a three-letter ISO code.')

  const state = readState()
  const record = {
    id: entry.id ?? makeId(),
    type: entry.type,
    date: entry.date ?? new Date().toISOString().slice(0, 10),
    customerId: entry.customerId ?? null,
    items: clone(entry.items ?? []),
    amountMinor: entry.amountMinor,
    currency: entry.currency,
    paidMinor: entry.paidMinor ?? 0,
    dueDate: entry.dueDate ?? null,
    note: entry.note ?? '',
    source: entry.source ?? 'manual',
    createdAt: entry.createdAt ?? now(),
    voidedAt: entry.voidedAt ?? null,
    history: clone(entry.history ?? []),
  }
  if (state.entries.some((existing) => existing.id === record.id)) throw new Error('An entry with that id already exists.')
  writeState({ ...state, entries: [...state.entries, record] })
  return clone(record)
}

export function updateEntry(id, changes) {
  const state = readState()
  const index = state.entries.findIndex((entry) => entry.id === id)
  if (index < 0) throw new Error('Entry not found.')
  const current = state.entries[index]
  const { id: _id, createdAt: _createdAt, history: _history, ...allowedChanges } = changes
  if (allowedChanges.amountMinor !== undefined) requireNonNegativeMinor(allowedChanges.amountMinor, 'amountMinor')
  if (allowedChanges.paidMinor !== undefined) requireNonNegativeMinor(allowedChanges.paidMinor, 'paidMinor')
  const updated = {
    ...current,
    ...clone(allowedChanges),
    history: [...current.history, { at: now(), snapshot: clone(current), changes: clone(allowedChanges) }],
  }
  const entries = [...state.entries]
  entries[index] = updated
  writeState({ ...state, entries })
  return clone(updated)
}

export function voidEntry(id) {
  const state = readState()
  const current = state.entries.find((entry) => entry.id === id)
  if (!current) throw new Error('Entry not found.')
  if (current.voidedAt) return clone(current)
  return updateEntry(id, { voidedAt: now() })
}

export function listEntries({ includeVoided = false } = {}) {
  const entries = readState().entries
  return clone(includeVoided ? entries : entries.filter((entry) => !entry.voidedAt))
}

export function addCustomer(customer) {
  const name = String(customer?.name ?? '').trim()
  if (!name) throw new TypeError('Customer name is required.')
  const state = readState()
  const record = {
    id: customer.id ?? makeId(),
    name,
    aliases: [...new Set((customer.aliases ?? []).map((alias) => String(alias).trim()).filter(Boolean))],
  }
  if (state.customers.some((existing) => existing.id === record.id)) throw new Error('A customer with that id already exists.')
  writeState({ ...state, customers: [...state.customers, record] })
  return clone(record)
}

export function findCustomers(query = '') {
  const customers = readState().customers
  const needle = String(query).trim().toLocaleLowerCase()
  const matches = needle
    ? customers.filter((customer) => [customer.name, ...customer.aliases].some((value) => value.toLocaleLowerCase().includes(needle)))
    : customers
  return clone(matches)
}

/** Merge source into target and retain an audit snapshot for every updated entry. */
export function mergeCustomers(sourceId, targetId) {
  if (!sourceId || !targetId || sourceId === targetId) throw new TypeError('Choose two different customers to merge.')
  const state = readState()
  const source = state.customers.find((customer) => customer.id === sourceId)
  const targetIndex = state.customers.findIndex((customer) => customer.id === targetId)
  if (!source || targetIndex < 0) throw new Error('Both customers must exist before merging.')
  const target = state.customers[targetIndex]
  const aliases = [...new Set([...target.aliases, source.name, ...source.aliases].filter((alias) => alias.toLocaleLowerCase() !== target.name.toLocaleLowerCase()))]
  const customers = state.customers.filter((customer) => customer.id !== sourceId)
  const nextTargetIndex = customers.findIndex((customer) => customer.id === targetId)
  customers[nextTargetIndex] = { ...target, aliases }
  const entries = state.entries.map((entry) => {
    if (entry.customerId !== sourceId) return entry
    const changes = { customerId: targetId }
    return {
      ...entry,
      ...changes,
      history: [...(entry.history ?? []), { at: now(), snapshot: clone(entry), changes: clone(changes) }],
    }
  })
  writeState({ ...state, customers, entries })
  return { sourceId, targetId, entriesMoved: state.entries.filter((entry) => entry.customerId === sourceId).length }
}

export function getSettings() {
  return clone(readState().settings)
}

export function saveSettings(settings) {
  const state = readState()
  const next = { ...state.settings, ...settings }
  if (!/^[A-Z]{3}$/.test(next.defaultCurrency)) throw new TypeError('Default currency must be a three-letter ISO code.')
  try { new Intl.NumberFormat(next.locale) } catch { throw new TypeError('Locale is not supported.') }
  writeState({ ...state, settings: next })
  return clone(next)
}

export function clearAllData() {
  writeState(defaultState())
}

export function exportJSON() {
  return JSON.stringify(readState(), null, 2)
}

const csvCell = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`

export function exportCSV() {
  const columns = ['id', 'type', 'date', 'customerId', 'amountMinor', 'currency', 'paidMinor', 'dueDate', 'note', 'source', 'createdAt', 'voidedAt']
  const rows = [columns.map(csvCell).join(',')]
  for (const entry of listEntries({ includeVoided: true })) {
    rows.push(columns.map((column) => csvCell(entry[column])).join(','))
  }
  return rows.join('\r\n')
}

export function importJSON(input) {
  const imported = typeof input === 'string' ? JSON.parse(input) : clone(input)
  if (!imported || !Array.isArray(imported.entries) || !Array.isArray(imported.customers)) {
    throw new TypeError('Import must contain entries and customers arrays.')
  }
  const incoming = migrate(imported)
  const current = readState()
  const entriesById = new Map(current.entries.map((entry) => [entry.id, entry]))
  const customersById = new Map(current.customers.map((customer) => [customer.id, customer]))
  for (const entry of incoming.entries) {
    if (!entry?.id || !['sale', 'payment', 'expense', 'refund'].includes(entry.type)) throw new TypeError('Import contains an invalid entry.')
    if (!entriesById.has(entry.id)) entriesById.set(entry.id, entry)
  }
  for (const customer of incoming.customers) {
    if (!customer?.id || !String(customer.name ?? '').trim()) throw new TypeError('Import contains an invalid customer.')
    if (!customersById.has(customer.id)) customersById.set(customer.id, customer)
  }
  const settings = { ...current.settings, ...incoming.settings }
  const result = writeState({
    ...current,
    entries: [...entriesById.values()],
    customers: [...customersById.values()],
    settings,
  })
  return { entriesImported: incoming.entries.length, customersImported: incoming.customers.length, version: result.version }
}
