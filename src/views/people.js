import { getBalancesByCustomer } from '../ledger/balances.js'
import { formatMoney } from '../ledger/money.js'
import { addEntry, findCustomers, getSettings, listEntries, mergeCustomers } from '../ledger/store.js'
import { toMinor } from '../ledger/money.js'
import { displayName } from '../ui/names.js'

const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]))

export function renderPeopleView() {
  const customers = findCustomers().sort((a, b) => a.name.localeCompare(b.name))
  const entries = listEntries()
  const balances = getBalancesByCustomer(entries, customers)
  const balancesByCustomer = new Map()
  for (const balance of balances) {
    const list = balancesByCustomer.get(balance.customerId) ?? []
    list.push(balance)
    balancesByCustomer.set(balance.customerId, list)
  }

  return `
    <section class="page-heading">
      <p class="eyebrow">YOUR PEOPLE</p>
      <h1>Keep good company.</h1>
      <p class="page-intro">A clear view of the people you work with and what’s outstanding.</p>
    </section>
    ${customers.length ? `
      <section class="people-section" aria-labelledby="people-heading">
        <div class="section-heading"><div><p class="eyebrow">CUSTOMERS</p><h2 id="people-heading">${customers.length} ${customers.length === 1 ? 'person' : 'people'}</h2></div><button class="button button-secondary" type="button" data-open-merge>Merge customers</button></div>
        <div class="people-list">
          ${customers.map((customer) => {
            const customerBalances = balancesByCustomer.get(customer.id) ?? []
            const relatedEntries = entries.filter((entry) => entry.customerId === customer.id).length
            return `
              <article class="person-row card">
                <div class="person-heading"><span class="person-avatar" aria-hidden="true">${escapeHTML(displayName(customer.name).charAt(0))}</span><div><h3>${escapeHTML(displayName(customer.name))}</h3><p class="muted">${relatedEntries} ${relatedEntries === 1 ? 'entry' : 'entries'}</p></div></div>
                <div class="person-balances" aria-label="Outstanding balances">
                  ${customerBalances.length ? customerBalances.map((balance) => `
                    <div class="person-balance"><span class="muted">${escapeHTML(balance.currency)} · ${balance.balanceMinor > 0 ? 'owes you' : 'credit'}</span><strong>${escapeHTML(formatMoney(Math.abs(balance.balanceMinor), balance.currency))}</strong></div>
                  `).join('') : '<span class="muted no-balance">No outstanding balance</span>'}
                </div><button class="button button-secondary record-payment" type="button" data-customer-id="${escapeHTML(customer.id)}" data-tour="record-payment">Record payment</button>
              </article>
            `
          }).join('')}
        </div>
      </section>
    ` : `
      <section class="empty-state card" aria-labelledby="empty-title">
        <div class="empty-illustration" aria-hidden="true">♧</div>
        <h2 id="empty-title">Your customer list is just getting started.</h2>
        <p class="empty-detail">People will appear here as you add them to your records.</p>
        <button class="button button-secondary" data-navigate="log" type="button">Go to Log</button>
      </section>
    `}
    ${customers.length ? `
      <dialog id="people-action-dialog" class="modal entry-dialog"><div class="modal-card"><button class="modal-close" type="button" data-close-people-dialog aria-label="Close">×</button><div id="people-action-content"></div></div></dialog>
    ` : ''}
  `
}

export function bindPeopleView(root) {
  const customers = findCustomers()
  const entries = listEntries()
  const dialog = root.querySelector('#people-action-dialog')
  const content = root.querySelector('#people-action-content')
  const close = () => dialog?.close()
  root.querySelector('[data-close-people-dialog]')?.addEventListener('click', close)

  root.querySelectorAll('.record-payment').forEach((button) => button.addEventListener('click', () => {
    const customer = customers.find((item) => item.id === button.dataset.customerId)
    if (!customer) return
    const currencies = [...new Set(entries.filter((entry) => entry.customerId === customer.id).map((entry) => entry.currency))]
    if (!currencies.length) currencies.push(getSettings().defaultCurrency)
    content.innerHTML = `
      <p class="eyebrow">RECORD PAYMENT</p><h2>Payment from ${escapeHTML(displayName(customer.name))}</h2>
      <form id="record-payment-form" class="entry-edit-form" data-tour="record-payment-form">
        <label>Date <input name="date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label>
        <label>Amount received <input name="amount" inputmode="decimal" required></label>
        <label>Currency <select name="currency">${currencies.map((currency) => `<option value="${escapeHTML(currency)}">${escapeHTML(currency)}</option>`).join('')}</select></label>
        <label class="wide-field">Note <input name="note" value="Payment received"></label>
        <button class="button button-primary" type="submit">Save payment</button>
      </form>
    `
    dialog.showModal()
    content.querySelector('#record-payment-form').addEventListener('submit', (event) => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const currency = form.get('currency')
      const amountMinor = toMinor(form.get('amount'), currency, getSettings().locale)
      if (amountMinor === null || amountMinor <= 0) {
        content.querySelector('.edit-form-error')?.remove()
        event.currentTarget.insertAdjacentHTML('beforeend', '<p class="card-error edit-form-error">Enter a positive amount in the selected currency.</p>')
        return
      }
      addEntry({ type: 'payment', date: form.get('date'), customerId: customer.id, items: [], amountMinor, currency, paidMinor: 0, note: form.get('note'), source: 'manual' })
      close()
    })
  }))

  root.querySelector('[data-open-merge]')?.addEventListener('click', () => {
    if (customers.length < 2) return
    content.innerHTML = `
      <p class="eyebrow">MERGE PEOPLE</p><h2>Combine customer records</h2>
      <p class="muted">Entries and edit history move to the selected customer. The other name is kept as an alias.</p>
      <form id="merge-customer-form" class="entry-edit-form">
        <label>Merge this person <select name="source">${customers.map((customer) => `<option value="${escapeHTML(customer.id)}">${escapeHTML(displayName(customer.name))}</option>`).join('')}</select></label>
        <label>Into this person <select name="target">${customers.map((customer, index) => `<option value="${escapeHTML(customer.id)}" ${index === 1 ? 'selected' : ''}>${escapeHTML(displayName(customer.name))}</option>`).join('')}</select></label>
        <button class="button button-primary" type="submit">Merge records</button>
      </form>
    `
    dialog.showModal()
    const formNode = content.querySelector('#merge-customer-form')
    const sourceSelect = formNode.elements.source
    const targetSelect = formNode.elements.target
    const syncChoices = () => [...targetSelect.options].forEach((option) => { option.disabled = option.value === sourceSelect.value })
    sourceSelect.addEventListener('change', syncChoices)
    syncChoices()
    formNode.addEventListener('submit', (event) => {
      event.preventDefault()
      const source = sourceSelect.value
      const target = targetSelect.value
      if (source === target) return
      if (!window.confirm('Merge these customer records? This action moves the entries and removes the source from the customer list.')) return
      mergeCustomers(source, target)
      close()
    })
  })
}
