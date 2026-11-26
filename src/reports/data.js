import { getWhoOwesMe } from '../ledger/balances.js'

function emptyTotals(currency) {
  return { currency, salesMinor: 0, paymentsReceivedMinor: 0, expensesMinor: 0, refundsMinor: 0, netMinor: 0 }
}

export function sumPeriodByCurrency(entries) {
  const totals = new Map()
  for (const entry of entries) {
    if (entry.voidedAt) continue
    const total = totals.get(entry.currency) ?? emptyTotals(entry.currency)
    if (entry.type === 'sale') {
      total.salesMinor += entry.amountMinor
      total.paymentsReceivedMinor += entry.paidMinor ?? 0
    } else if (entry.type === 'payment') {
      total.paymentsReceivedMinor += entry.amountMinor
    } else if (entry.type === 'expense') {
      total.expensesMinor += entry.amountMinor
    } else if (entry.type === 'refund') {
      total.refundsMinor += entry.amountMinor
    }
    totals.set(entry.currency, total)
  }
  return [...totals.values()].map((total) => ({
    ...total,
    netMinor: total.salesMinor - total.expensesMinor - total.refundsMinor,
  })).sort((a, b) => a.currency.localeCompare(b.currency))
}

function sumItemsByCurrency(entries) {
  const items = new Map()
  for (const entry of entries) {
    if (entry.voidedAt || entry.type !== 'sale') continue
    for (const item of entry.items ?? []) {
      const name = String(item.name ?? '').trim()
      if (!name || typeof item.quantity !== 'number' || !Number.isFinite(item.quantity) || item.quantity <= 0) continue
      const key = `${entry.currency}\u0000${name.toLocaleLowerCase()}\u0000${String(item.unit ?? '').toLocaleLowerCase()}`
      const total = items.get(key) ?? { currency: entry.currency, name, unit: item.unit ?? '', quantity: 0, revenueMinor: 0 }
      total.quantity += item.quantity
      if (Number.isSafeInteger(item.unitPriceMinor) && item.unitPriceMinor >= 0) {
        total.revenueMinor += Math.round(item.quantity * item.unitPriceMinor)
      }
      items.set(key, total)
    }
  }
  return [...items.values()]
}

function dateShift(date, days) {
  const shifted = new Date(`${date}T00:00:00.000Z`)
  shifted.setUTCDate(shifted.getUTCDate() + days)
  return shifted.toISOString().slice(0, 10)
}

export function reportWindows(today = new Date().toISOString().slice(0, 10)) {
  const weekday = new Date(`${today}T00:00:00.000Z`).getUTCDay()
  const daysSinceMonday = (weekday + 6) % 7
  return {
    week: { from: dateShift(today, -daysSinceMonday), to: today },
    month: { from: `${today.slice(0, 7)}-01`, to: today },
  }
}

export function calculateReports(entries, customers, today = new Date().toISOString().slice(0, 10)) {
  const windows = reportWindows(today)
  const inWindow = (window) => entries.filter((entry) => !entry.voidedAt && entry.date >= window.from && entry.date <= window.to)
  const items = sumItemsByCurrency(entries)
  const currencies = [...new Set(entries.filter((entry) => !entry.voidedAt).map((entry) => entry.currency))].sort()
  const balances = getWhoOwesMe(entries, customers)
  return {
    windows,
    week: sumPeriodByCurrency(inWindow(windows.week)),
    month: sumPeriodByCurrency(inWindow(windows.month)),
    balances,
    topOwes: currencies.map((currency) => balances.find((balance) => balance.currency === currency)).filter(Boolean),
    topItemsByQuantity: currencies.map((currency) => items.filter((item) => item.currency === currency).sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name))[0]).filter(Boolean),
    topItemsByRevenue: currencies.map((currency) => items.filter((item) => item.currency === currency).sort((a, b) => b.revenueMinor - a.revenueMinor || a.name.localeCompare(b.name))[0]).filter(Boolean),
  }
}

/** The cloud summary receives numeric aggregates and currency codes only, never labels or notes. */
export function buildAggregateSummaryPrompt(reports) {
  const aggregate = {
    week: reports.week.map(({ currency, salesMinor, paymentsReceivedMinor, expensesMinor, refundsMinor, netMinor }) => ({ currency, salesMinor, paymentsReceivedMinor, expensesMinor, refundsMinor, netMinor })),
    month: reports.month.map(({ currency, salesMinor, paymentsReceivedMinor, expensesMinor, refundsMinor, netMinor }) => ({ currency, salesMinor, paymentsReceivedMinor, expensesMinor, refundsMinor, netMinor })),
    largestOutstandingByCurrency: reports.topOwes.map(({ currency, balanceMinor }) => ({ currency, balanceMinor })),
    topItemMetricsByCurrency: reports.topItemsByQuantity.map((item) => ({
      currency: item.currency,
      highestQuantity: item.quantity,
      highestItemRevenueMinor: reports.topItemsByRevenue.find((top) => top.currency === item.currency)?.revenueMinor ?? 0,
    })),
  }
  return `Write a short plain-English business summary using only these aggregate totals. Do not infer causes or add advice. Do not mention customer or item names. Currency codes are separate and must never be combined.\nAggregate data (minor units): ${JSON.stringify(aggregate)}`
}
