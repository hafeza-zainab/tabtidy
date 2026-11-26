import { getTotalsByCurrency } from '../ledger/balances.js'
import { formatMoney } from '../ledger/money.js'
import { findCustomers, getSettings, listEntries, updateEntry, voidEntry } from '../ledger/store.js'
import { toMinor } from '../ledger/money.js'
import { displayName } from '../ui/names.js'

const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]))

const typeLabels = { sale: 'Sale', payment: 'Payment', expense: 'Expense', refund: 'Refund' }
const moneyInput = (minor, currency) => {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits
  return (minor / (10 ** digits)).toFixed(digits)
}

export function renderLedgerView() {
  const entries = listEntries().slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  const customerList = findCustomers()
  const customers = new Map(customerList.map((customer) => [customer.id, displayName(customer.name)]))
  const currencies = [...new Set(entries.map((entry) => entry.currency))].sort()
  const totals = getTotalsByCurrency(entries)

  return `
    <section class="page-heading">
      <p class="eyebrow">THE LEDGER</p>
      <h1>Everything, accounted for.</h1>
      <p class="page-intro">A clear record of sales, payments, expenses, and refunds.</p>
    </section>
    ${entries.length ? `
      <section class="ledger-totals" aria-label="Net recorded by currency">
        ${totals.length ? totals.map(({ currency, amountMinor }) => `
          <article class="ledger-total card"><span class="muted">Net recorded · ${escapeHTML(currency)}</span><strong>${escapeHTML(formatMoney(amountMinor, currency))}</strong></article>
        `).join('') : '<p class="muted">No sales, expenses, or refunds to total yet.</p>'}
      </section>
      <section class="ledger-section" aria-labelledby="ledger-entries-heading">
        <div class="section-heading"><div><p class="eyebrow">ALL ACTIVITY</p><h2 id="ledger-entries-heading">${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}</h2></div></div>
        <form id="ledger-filters" class="ledger-filters" aria-label="Filter ledger entries">
          <label>From <input type="date" name="from"></label>
          <label>To <input type="date" name="to"></label>
          <label>Type <select name="type"><option value="">All types</option>${Object.entries(typeLabels).map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}</select></label>
          <label>Customer <select name="customer"><option value="">All customers</option>${customerList.map((customer) => `<option value="${escapeHTML(customer.id)}">${escapeHTML(displayName(customer.name))}</option>`).join('')}</select></label>
          <label>Currency <select name="currency" data-tour="ledger-currency-filter"><option value="">All currencies</option>${currencies.map((currency) => `<option value="${escapeHTML(currency)}">${escapeHTML(currency)}</option>`).join('')}</select></label>
        </form>
        <div class="ledger-list">
          ${entries.map((entry) => `
            <article class="ledger-row card" data-ledger-entry data-date="${escapeHTML(entry.date)}" data-type="${escapeHTML(entry.type)}" data-customer="${escapeHTML(entry.customerId ?? '')}" data-currency="${escapeHTML(entry.currency)}">
              <div class="ledger-row-main"><span class="ledger-type">${escapeHTML(typeLabels[entry.type] ?? entry.type)}</span><h3>${escapeHTML(customers.get(entry.customerId) ?? (entry.type === 'expense' ? 'Business expense' : 'No customer'))}</h3><p class="muted">${escapeHTML(entry.date)}${entry.note ? ` · ${escapeHTML(entry.note)}` : ''}</p></div>
              <div class="ledger-row-actions"><strong class="ledger-amount">${escapeHTML(formatMoney(entry.amountMinor, entry.currency))}<small>${escapeHTML(entry.currency)}</small></strong><button class="button button-secondary entry-details" data-entry-id="${escapeHTML(entry.id)}" data-tour="entry-details" type="button">Details</button></div>
            </article>
          `).join('')}
          <p id="ledger-no-filter-results" class="empty-mini card" hidden>No entries match these filters.</p>
        </div>
      </section>
      <dialog id="entry-detail-dialog" class="modal entry-dialog"><div class="modal-card"><button class="modal-close" type="button" data-close-dialog aria-label="Close">×</button><div id="entry-detail-content"></div></div></dialog>
    ` : `
      <section class="empty-state card" aria-labelledby="empty-title">
        <div class="empty-illustration" aria-hidden="true">▤</div>
        <h2 id="empty-title">Nothing in the ledger yet.</h2>
        <p class="empty-detail">When you’re ready, start with a note about a sale or expense. Your entries will appear here.</p>
        <button class="button button-secondary" data-navigate="log" type="button">Go to Log</button>
      </section>
    `}
  `
}

export function bindLedgerView(root) {
  const filters = root.querySelector('#ledger-filters')
  const rows = [...root.querySelectorAll('[data-ledger-entry]')]
  const noResults = root.querySelector('#ledger-no-filter-results')
  const applyFilters = () => {
    const values = new FormData(filters)
    let visible = 0
    for (const row of rows) {
      const show = (!values.get('from') || row.dataset.date >= values.get('from'))
        && (!values.get('to') || row.dataset.date <= values.get('to'))
        && (!values.get('type') || row.dataset.type === values.get('type'))
        && (!values.get('customer') || row.dataset.customer === values.get('customer'))
        && (!values.get('currency') || row.dataset.currency === values.get('currency'))
      row.hidden = !show
      if (show) visible += 1
    }
    noResults.hidden = visible > 0
  }
  filters.addEventListener('input', applyFilters)
  filters.addEventListener('change', applyFilters)

  const dialog = root.querySelector('#entry-detail-dialog')
  const content = root.querySelector('#entry-detail-content')
  root.querySelector('[data-close-dialog]')?.addEventListener('click', () => dialog.close())
  const customerList = findCustomers()
  const customerName = (id) => displayName(customerList.find((person) => person.id === id)?.name ?? '')
  const showDetails = (entry, editing = false) => {
    const history = entry.history ?? []
    content.innerHTML = `
      <p class="eyebrow">ENTRY DETAIL</p><h2>${escapeHTML(typeLabels[entry.type] ?? entry.type)} · ${escapeHTML(formatMoney(entry.amountMinor, entry.currency))}</h2>
      ${editing ? `<form id="entry-edit-form" class="entry-edit-form">
        <label>Type <select name="type">${Object.entries(typeLabels).map(([key, label]) => `<option value="${key}" ${entry.type === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
        <label>Date <input name="date" type="date" value="${escapeHTML(entry.date)}" required></label>
        <label>Customer <select name="customerId"><option value="">No customer</option>${customerList.map((person) => `<option value="${escapeHTML(person.id)}" ${entry.customerId === person.id ? 'selected' : ''}>${escapeHTML(displayName(person.name))}</option>`).join('')}</select></label>
        <label>Amount <input name="amount" value="${escapeHTML(moneyInput(entry.amountMinor, entry.currency))}" required></label>
        <label>Currency <input value="${escapeHTML(entry.currency)}" disabled aria-label="Currency cannot be changed"></label>
        <label>Paid so far <input name="paid" value="${escapeHTML(moneyInput(entry.paidMinor, entry.currency))}" required></label>
        <label>Due date <input name="dueDate" type="date" value="${escapeHTML(entry.dueDate ?? '')}"></label>
        <label class="wide-field">Note <textarea name="note">${escapeHTML(entry.note)}</textarea></label>
        <p class="muted wide-field">Saving records the previous values in this entry’s edit history.</p><button class="button button-primary" type="submit" data-tour="save-entry-edit">Save changes</button>
      </form>` : `
        <p class="muted">${escapeHTML(entry.date)} · ${escapeHTML(customerName(entry.customerId) || 'No customer')}</p>
        <p>${escapeHTML(entry.note || 'No note')}</p>
        <p>Paid: ${escapeHTML(formatMoney(entry.paidMinor, entry.currency))} · Due: ${escapeHTML(entry.dueDate ?? 'No due date')}</p>
        <div class="detail-actions"><button type="button" class="button button-secondary" data-edit-entry data-tour="edit-entry">Edit</button><button type="button" class="button button-secondary" data-void-entry data-tour="void-entry">Void entry</button></div>
      `}
      <section class="edit-history"><h3>Edit history (${history.length})</h3>${history.length ? `<ol>${history.slice().reverse().map((record) => `<li><time>${escapeHTML(new Date(record.at).toLocaleString())}</time> · ${escapeHTML(Object.keys(record.changes ?? {}).join(', ') || 'Updated')}</li>`).join('')}</ol>` : '<p class="muted">No edits recorded.</p>'}</section>
    `
    dialog.showModal()
    content.querySelector('[data-edit-entry]')?.addEventListener('click', () => showDetails(entry, true))
    content.querySelector('[data-void-entry]')?.addEventListener('click', () => {
      if (!window.confirm('Void this entry? It will remain in history and can be exported.')) return
      voidEntry(entry.id)
      dialog.close()
      location.hash = '#ledger'
    })
    content.querySelector('#entry-edit-form')?.addEventListener('submit', (event) => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const amountMinor = toMinor(form.get('amount'), entry.currency, getSettings().locale)
      const paidMinor = toMinor(form.get('paid'), entry.currency, getSettings().locale)
      if (amountMinor === null || amountMinor < 0 || paidMinor === null || paidMinor < 0) {
        content.querySelector('.edit-form-error')?.remove()
        event.currentTarget.insertAdjacentHTML('beforeend', '<p class="card-error edit-form-error">Enter valid non-negative amounts for this currency.</p>')
        return
      }
      if (!window.confirm('Save these changes? The previous entry will be preserved in edit history.')) return
      updateEntry(entry.id, {
        type: form.get('type'), date: form.get('date'), customerId: form.get('customerId') || null,
        amountMinor, paidMinor, dueDate: form.get('dueDate') || null, note: form.get('note'),
      })
      dialog.close()
      location.hash = '#ledger'
    })
  }

  root.querySelectorAll('.entry-details').forEach((button) => button.addEventListener('click', () => {
    const entry = listEntries().find((item) => item.id === button.dataset.entryId)
    if (entry) showDetails(entry)
  }))
}
