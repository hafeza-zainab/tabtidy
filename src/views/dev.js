import { getWhoOwesMe } from '../ledger/balances.js'
import { formatMoney } from '../ledger/money.js'
import { addCustomer, addEntry, findCustomers, listEntries } from '../ledger/store.js'

const today = () => new Date().toISOString().slice(0, 10)

function getOrCreateCustomer(name) {
  const existing = findCustomers().find((customer) => customer.name.toLocaleLowerCase() === name.toLocaleLowerCase())
  return existing ?? addCustomer({ name })
}

export function renderDevView() {
  return `
    <section class="page-heading">
      <p class="eyebrow">DEVELOPER PREVIEW</p>
      <h1>Money and balances.</h1>
      <p class="page-intro">A temporary workspace for checking the ledger math and local storage.</p>
    </section>
    <section class="dev-panel card">
      <div>
        <p class="setup-label">SAMPLE DATA</p>
        <h2>See a few balances</h2>
        <p class="muted">This adds fictional customers and entries to this browser’s local TabTidy data.</p>
      </div>
      <button id="add-sample-entries" class="button button-primary" type="button">Add sample entries</button>
    </section>
    <section class="dev-results" aria-live="polite" aria-labelledby="dev-results-title">
      <div class="section-heading"><div><p class="eyebrow">CURRENT TOTALS</p><h2 id="dev-results-title">Who owes me</h2></div><span id="entry-count" class="count-pill"></span></div>
      <div id="balance-list" class="balance-list"></div>
    </section>
  `
}

function paintBalances(root) {
  const entries = listEntries()
  const customers = findCustomers()
  const balances = getWhoOwesMe(entries, customers)
  root.querySelector('#entry-count').textContent = `${entries.length} active ${entries.length === 1 ? 'entry' : 'entries'}`
  root.querySelector('#balance-list').innerHTML = balances.length
    ? balances.map((balance) => `
      <article class="balance-row card">
        <div><h3>${balance.customerName}</h3><p class="muted">${balance.currency} · still owed</p></div>
        <strong>${formatMoney(balance.balanceMinor, balance.currency)}</strong>
      </article>
    `).join('')
    : '<div class="empty-mini card"><p>No balances yet. Add sample entries to preview the totals.</p></div>'
}

export function bindDevView(root) {
  paintBalances(root)
  root.querySelector('#add-sample-entries').addEventListener('click', () => {
    const maria = getOrCreateCustomer('Maria Santos')
    const leo = getOrCreateCustomer('Leo Chen')

    addEntry({
      type: 'sale', date: today(), customerId: maria.id,
      items: [{ name: 'Handmade candles', quantity: 3, unit: 'each', unitPriceMinor: 1200 }],
      amountMinor: 3600, currency: 'USD', paidMinor: 1200, dueDate: null,
      note: 'Sample sale with a partial payment', source: 'manual',
    })
    addEntry({
      type: 'payment', date: today(), customerId: maria.id,
      items: [], amountMinor: 1000, currency: 'USD', paidMinor: 0, dueDate: null,
      note: 'Sample follow-up payment', source: 'manual',
    })
    addEntry({
      type: 'sale', date: today(), customerId: leo.id,
      items: [{ name: 'Gift baskets', quantity: 2, unit: 'each', unitPriceMinor: 1750 }],
      amountMinor: 3500, currency: 'USD', paidMinor: 0, dueDate: null,
      note: 'Sample sale', source: 'manual',
    })
    paintBalances(root)
  })
}
