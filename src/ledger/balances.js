function addTo(map, key, amount) {
  map.set(key, (map.get(key) ?? 0) + amount)
}

function signedContribution(entry) {
  if (entry.type === 'sale') return entry.amountMinor - (entry.paidMinor ?? 0)
  if (entry.type === 'payment' || entry.type === 'refund') return -entry.amountMinor
  return 0
}

export function getBalancesByCustomer(entries, customers = []) {
  const names = new Map(customers.map((customer) => [customer.id, customer.name]))
  const balances = new Map()
  for (const entry of entries) {
    if (entry.voidedAt || !entry.customerId) continue
    const amount = signedContribution(entry)
    if (!amount) continue
    const key = `${entry.customerId}\u0000${entry.currency}`
    addTo(balances, key, amount)
  }
  return [...balances.entries()].map(([key, balanceMinor]) => {
    const [customerId, currency] = key.split('\u0000')
    return { customerId, customerName: names.get(customerId) ?? 'Unknown customer', currency, balanceMinor }
  }).sort((a, b) => a.customerName.localeCompare(b.customerName) || a.currency.localeCompare(b.currency))
}

export function getTotalsByCurrency(entries) {
  const totals = new Map()
  for (const entry of entries) {
    if (entry.voidedAt) continue
    const amount = entry.type === 'sale' ? entry.amountMinor : entry.type === 'refund' || entry.type === 'expense' ? -entry.amountMinor : 0
    if (amount) addTo(totals, entry.currency, amount)
  }
  return [...totals.entries()].map(([currency, amountMinor]) => ({ currency, amountMinor })).sort((a, b) => a.currency.localeCompare(b.currency))
}

export function getWhoOwesMe(entries, customers = []) {
  return getBalancesByCustomer(entries, customers)
    .filter((balance) => balance.balanceMinor > 0)
    .sort((a, b) => a.currency.localeCompare(b.currency) || b.balanceMinor - a.balanceMinor)
}
