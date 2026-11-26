import { addCustomer, addEntry, findCustomers, listEntries } from './store.js'

const today = () => new Date().toISOString().slice(0, 10)

/** Adds stable, fictional sample records once so demo buttons can be clicked repeatedly. */
export function loadSampleData() {
  const beforeCustomers = new Set(findCustomers().map((customer) => customer.id))
  const beforeEntries = new Set(listEntries({ includeVoided: true }).map((entry) => entry.id))
  const customers = [
    { id: 'tabtidy-sample-maya', name: 'Maya Chen', aliases: [] },
    { id: 'tabtidy-sample-leo', name: 'Leo Carter', aliases: [] },
    { id: 'tabtidy-sample-anika', name: 'Anika Rao', aliases: [] },
  ]
  const existingCustomers = findCustomers()
  for (const customer of customers) {
    if (!existingCustomers.some((existing) => existing.id === customer.id)) addCustomer(customer)
  }

  const date = today()
  const entries = [
    {
      id: 'tabtidy-sample-usd-sale-maya', type: 'sale', date, customerId: 'tabtidy-sample-maya',
      items: [{ name: 'Hand-poured candles', quantity: 3, unit: 'each', unitPriceMinor: 1200 }],
      amountMinor: 3600, currency: 'USD', paidMinor: 1200, dueDate: null,
      note: 'Sample only · fictional USD sale', source: 'manual',
    },
    {
      id: 'tabtidy-sample-usd-payment-maya', type: 'payment', date, customerId: 'tabtidy-sample-maya',
      items: [], amountMinor: 800, currency: 'USD', paidMinor: 0, dueDate: null,
      note: 'Sample only · fictional USD payment', source: 'manual',
    },
    {
      id: 'tabtidy-sample-usd-sale-leo', type: 'sale', date, customerId: 'tabtidy-sample-leo',
      items: [{ name: 'Gift baskets', quantity: 2, unit: 'each', unitPriceMinor: 1750 }],
      amountMinor: 3500, currency: 'USD', paidMinor: 0, dueDate: null,
      note: 'Sample only · fictional USD sale', source: 'manual',
    },
    {
      id: 'tabtidy-sample-eur-sale-anika', type: 'sale', date, customerId: 'tabtidy-sample-anika',
      items: [{ name: 'Paper planners', quantity: 2, unit: 'each', unitPriceMinor: 2400 }],
      amountMinor: 4800, currency: 'EUR', paidMinor: 1800, dueDate: null,
      note: 'Sample only · fictional EUR sale', source: 'manual',
    },
    {
      id: 'tabtidy-sample-eur-payment-anika', type: 'payment', date, customerId: 'tabtidy-sample-anika',
      items: [], amountMinor: 1000, currency: 'EUR', paidMinor: 0, dueDate: null,
      note: 'Sample only · fictional EUR payment', source: 'manual',
    },
    {
      id: 'tabtidy-sample-eur-expense', type: 'expense', date, customerId: null,
      items: [{ name: 'Packing supplies', quantity: 1, unit: 'purchase', unitPriceMinor: 1200 }],
      amountMinor: 1200, currency: 'EUR', paidMinor: 1200, dueDate: null,
      note: 'Sample only · fictional EUR expense', source: 'manual',
    },
  ]
  const existingEntries = new Set(listEntries({ includeVoided: true }).map((entry) => entry.id))
  for (const entry of entries) {
    if (!existingEntries.has(entry.id)) addEntry(entry)
  }
  return {
    customersAdded: findCustomers().filter((customer) => !beforeCustomers.has(customer.id)).length,
    entriesAdded: listEntries({ includeVoided: true }).filter((entry) => !beforeEntries.has(entry.id)).length,
  }
}
