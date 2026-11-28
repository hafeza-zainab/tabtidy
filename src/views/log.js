import { formatMoney, toMinor } from '../ledger/money.js'
import {
  addCustomer,
  addEntry,
  findCustomers,
  getSettings,
  listEntries,
  voidEntry,
} from '../ledger/store.js'
import { parseNote, TRANSACTION_SCHEMA, validateTransactions } from '../ai/parseNote.js'
import { displayName } from '../ui/names.js'
import { startDemoTour } from '../demo/tour.js'
import { loadSampleData } from '../ledger/samples.js'

const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]))

const today = () => new Date().toISOString().slice(0, 10)
const moneyInput = (minor, currency) => {
  if (!Number.isSafeInteger(minor)) return ''
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits
  return (minor / (10 ** digits)).toFixed(digits)
}

function customerNameFor(id, customers) {
  return displayName(customers.find((customer) => customer.id === id)?.name ?? 'Unknown customer')
}

function recentEntriesHTML() {
  const customers = findCustomers()
  const entries = listEntries().slice(-5).reverse()
  if (!entries.length) {
    return '<div class="empty-mini card"><p>Your recent entries will show here after you save a confirmed note.</p><button class="button button-secondary" id="load-log-sample-data" type="button">Load sample data</button></div>'
  }
  return entries.map((entry) => `
    <article class="recent-row card">
      <div><h3>${escapeHTML(entry.type[0].toUpperCase() + entry.type.slice(1))}</h3><p class="muted">${escapeHTML(customerNameFor(entry.customerId, customers))} · ${escapeHTML(entry.date)}</p></div>
      <strong>${escapeHTML(formatMoney(entry.amountMinor, entry.currency))}</strong>
    </article>
  `).join('')
}

export function renderLogView() {
  return `
    <section class="page-heading log-heading">
      <p class="eyebrow">THE DAILY LOG</p>
      <h1>Your business, in a few words.</h1>
      <p class="page-intro">Write a quick note. Review what TabTidy understood before anything is added to your books.</p>
      <button class="button button-primary demo-start-button" type="button" data-tour-start>Watch the demo</button>
    </section>
    <section class="note-entry card">
      <label for="business-note" class="prompt-label">What happened?</label>
      <textarea id="business-note" class="input note-input" rows="4" placeholder="Sold 3 candles to Maria, $36, she'll pay Friday" data-tour="note-input"></textarea>
      <div class="note-actions">
        <span class="muted shortcut-hint">Ctrl + Enter to parse</span>
        <div class="button-row">
          <button id="use-sample-result" class="button button-secondary" type="button" data-tour="sample-result">Use prepared sample result</button>
          <button id="parse-business-note" class="button button-primary" type="button">Parse note</button>
        </div>
      </div>
      <p id="parse-status" class="form-status" role="status" aria-live="polite"></p>
    </section>
    <section id="confirm-section" class="confirm-section" hidden>
      <div class="section-heading">
        <div><p class="eyebrow">REVIEW BEFORE SAVING</p><h2>Confirm each transaction</h2></div>
        <button id="save-all-transactions" class="button button-primary" type="button">Save all</button>
      </div>
      <div id="confirm-cards" class="confirm-cards"></div>
    </section>
    <section class="recent-section">
      <div class="section-heading"><div><p class="eyebrow">YOUR BOOKS</p><h2>Recent entries</h2></div></div>
      <div id="recent-entries" class="recent-list">${recentEntriesHTML()}</div>
    </section>
  `
}

function renderCard(transaction, index, source, ms, customers) {
  const id = `transaction-${index}`
  const ambiguityText = transaction.ambiguities?.length
    ? `<div class="ambiguity-note"><strong>Needs a quick check</strong><ul>${transaction.ambiguities.map((item) => `<li>${escapeHTML(item)}</li>`).join('')}</ul></div>`
    : ''
  const customerOptions = customers.map((customer) => `
    <option value="${escapeHTML(customer.id)}" ${customer.id === transaction.customerId ? 'selected' : ''}>${escapeHTML(displayName(customer.name))}</option>
  `).join('')
  const selectedNew = !transaction.customerId ? 'selected' : ''
  const items = transaction.items.length ? transaction.items.map((item, itemIndex) => `
    <div class="item-edit-row" data-item-index="${itemIndex}">
      <label>Item <input class="item-name" value="${escapeHTML(item.name)}" aria-label="Item ${itemIndex + 1} name"></label>
      <label class="${item.quantity == null ? 'needs-attention' : ''}">Qty <input class="item-quantity" type="number" min="0" step="any" value="${item.quantity ?? ''}" aria-label="Item ${itemIndex + 1} quantity" ${item.quantity == null ? 'placeholder="Required"' : ''}></label>
      <label>Unit <input class="item-unit" value="${escapeHTML(item.unit ?? '')}" aria-label="Item ${itemIndex + 1} unit"></label>
      <label class="${item.unitPriceMinor == null ? 'needs-attention' : ''}">Unit price <input class="item-price" inputmode="decimal" value="${escapeHTML(moneyInput(item.unitPriceMinor, transaction.currency))}" aria-label="Item ${itemIndex + 1} unit price" ${item.unitPriceMinor == null ? 'placeholder="Required"' : ''}></label>
    </div>
  `).join('') : '<p class="muted no-items">No line items were identified. You can still confirm the transaction total.</p>'

  return `
    <article class="confirm-card card" id="${id}" data-index="${index}">
      <div class="confirm-card-heading">
        <div><span class="source-badge source-${escapeHTML(source)}">${escapeHTML(source)} · ${Math.max(0, Math.round(ms ?? 0))} ms</span><h3>Transaction ${index + 1}</h3></div>
        <button class="text-button discard-transaction" type="button">Discard</button>
      </div>
      ${ambiguityText}
      <div class="confirm-fields">
        <label>Type
          <select class="transaction-type">
            ${['sale', 'payment', 'expense', 'refund'].map((type) => `<option value="${type}" ${transaction.type === type ? 'selected' : ''}>${type[0].toUpperCase() + type.slice(1)}</option>`).join('')}
          </select>
        </label>
        <label>Customer
          <select class="transaction-customer">
            <option value="" ${selectedNew}>New or choose customer…</option>${customerOptions}
          </select>
        </label>
        <label class="new-customer-field ${!transaction.customerId && transaction.type !== 'expense' ? 'needs-attention' : ''}">Customer name
          <input class="new-customer-name" value="${escapeHTML(displayName(transaction.customerName ?? ''))}" placeholder="Enter a name or leave blank">
        </label>
        <label class="amount-field ${transaction.amountMinor == null ? 'needs-attention' : ''}">Total amount
          <input class="transaction-amount" inputmode="decimal" value="${escapeHTML(moneyInput(transaction.amountMinor, transaction.currency))}" placeholder="Required" aria-required="true">
        </label>
        <label>Currency
          <input class="transaction-currency" maxlength="3" value="${escapeHTML(transaction.currency)}" aria-label="Currency ISO code">
        </label>
        <label>Paid so far
          <input class="transaction-paid ${transaction.paidMinor == null ? 'needs-attention' : ''}" inputmode="decimal" value="${escapeHTML(moneyInput(transaction.paidMinor, transaction.currency))}" placeholder="${transaction.paidMinor == null ? 'Required' : '0'}">
        </label>
        <label>Due date
          <input class="transaction-due" type="date" value="${escapeHTML(transaction.dueDate ?? '')}">
        </label>
      </div>
      <div class="item-edit-list"><p class="field-heading">Line items</p>${items}</div>
      <div class="confirm-actions"><button class="button button-primary save-transaction" type="button" data-tour="confirm-save">Save transaction</button></div>
      <p class="card-error" role="status" aria-live="polite"></p>
    </article>
  `
}

function updateRecentEntries() {
  const recent = document.querySelector('#recent-entries')
  if (recent) recent.innerHTML = recentEntriesHTML()
}

export function showTransactions(root, transactions, { source, ms }) {
  const customerList = findCustomers()
  const cards = root.querySelector('#confirm-cards')
  cards.innerHTML = transactions.map((transaction, index) => renderCard(transaction, index, source, ms, customerList)).join('')
  root.querySelector('#confirm-section').hidden = transactions.length === 0
  cards.querySelectorAll('.transaction-customer').forEach((select) => {
    const customerNameInput = select.closest('.confirm-card').querySelector('.new-customer-name')
    const updateNewName = () => {
      customerNameInput.closest('label').hidden = Boolean(select.value)
    }
    select.addEventListener('change', updateNewName)
    updateNewName()
  })
}

export function bindLogView(root, { runModel, requestCloudApproval, showToast }) {
  root.querySelector('[data-tour-start]')?.addEventListener('click', () => startDemoTour())
  root.querySelector('#load-log-sample-data')?.addEventListener('click', () => {
    loadSampleData()
    updateRecentEntries()
  })
  const textarea = root.querySelector('#business-note')
  const parseButton = root.querySelector('#parse-business-note')
  const status = root.querySelector('#parse-status')
  let parsed = []
  let parsedSource = 'manual'
  let parsedMs = 0

  async function parseCurrentNote({ sample = false } = {}) {
    const note = textarea.value.trim()
    if (!note) {
      status.textContent = 'Write a short note before parsing.'
      textarea.focus()
      return
    }
    parseButton.disabled = true
    status.textContent = sample ? 'Loading a local sample result…' : 'Parsing on this device. First use can take a while as Chrome prepares its model…'
    try {
      const settings = getSettings()
      let result
      if (sample) {
        const customers = findCustomers()
        const lowered = note.toLowerCase()
        const payment = /\b(payment|paid|received)\b/.test(lowered)
        const euro = /\b(eur|euro|€)\b/.test(lowered)
        const sampleOutput = { transactions: [{
          type: payment ? 'payment' : 'sale',
          customerName: payment ? 'Maria' : euro ? 'Anika Rao' : 'Maria',
          items: payment ? [] : [{ name: euro ? 'paper planners' : 'handmade candles', quantity: euro ? 2 : 3, unit: 'each', unitPrice: euro ? 24 : 12 }],
          totalAmount: payment ? 12 : euro ? 48 : 36,
          currency: euro ? 'EUR' : null,
          amountPaid: 0,
          dueDate: null,
          ambiguities: [],
        }] }
        const transactions = validateTransactions(sampleOutput, {
          customers,
          defaultCurrency: settings.defaultCurrency,
        })
        result = { transactions, source: 'sample', ms: 0, escalated: false, reasons: [] }
      } else {
        result = await parseNote(note, {
          today: today(),
          defaultCurrency: settings.defaultCurrency,
          locale: settings.locale,
          customers: findCustomers(),
          products: [],
          runModel: (request) => runModel({
            ...request,
            onProgress: (progress) => { status.textContent = `Preparing the on-device model: ${Math.round(progress * 100)}%` },
            onRetry: () => { status.textContent = 'The cloud model is busy, retrying...' },
          }),
          onCloudPreview: requestCloudApproval,
          privateMode: settings.privateMode,
        })
      }
      if (result.cancelled) {
        status.textContent = 'Cloud request cancelled. Nothing was sent or saved.'
        return
      }
      parsed = result.transactions
      parsedSource = result.source
      parsedMs = result.ms ?? 0
      showTransactions(root, parsed, { source: parsedSource, ms: parsedMs })
      status.textContent = parsed.length
        ? `${parsed.length} transaction${parsed.length === 1 ? '' : 's'} ready for your review.`
        : 'No transactions were found in that note.'
    } catch (error) {
      status.textContent = error.message
      console.error('Note parsing failed:', error)
    } finally {
      parseButton.disabled = false
    }
  }

  parseButton.addEventListener('click', () => parseCurrentNote())
  textarea.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault()
      parseCurrentNote()
    }
  })

  root.querySelector('#use-sample-result')?.addEventListener('click', () => parseCurrentNote({ sample: true }))

  function saveCard(card) {
    const errorNode = card.querySelector('.card-error')
    errorNode.textContent = ''
    try {
      const currency = card.querySelector('.transaction-currency').value.trim().toUpperCase()
      const amountMinor = toMinor(card.querySelector('.transaction-amount').value, currency, getSettings().locale)
      const paidInput = card.querySelector('.transaction-paid').value.trim() || '0'
      const paidMinor = toMinor(paidInput, currency, getSettings().locale)
      if (amountMinor === null || amountMinor <= 0) throw new Error('Enter a valid positive total amount.')
      if (paidMinor === null || paidMinor < 0) throw new Error('Enter a valid paid amount or zero.')
      if (!card.querySelector('.transaction-paid').value.trim()) throw new Error('Confirm the amount paid so far. Enter 0 if nothing has been paid.')
      const dueDate = card.querySelector('.transaction-due').value || null
      if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new Error('Enter a valid due date.')

      const customerSelect = card.querySelector('.transaction-customer')
      let customerId = customerSelect.value || null
      const newCustomerName = customerId ? '' : card.querySelector('.new-customer-name').value.trim()
      if (!customerId && !newCustomerName && card.querySelector('.transaction-type').value !== 'expense') {
        throw new Error('Choose an existing customer or add a name before saving this transaction.')
      }
      const items = [...card.querySelectorAll('.item-edit-row')].map((row) => {
        const name = row.querySelector('.item-name').value.trim()
        const quantityInput = row.querySelector('.item-quantity').value.trim()
        const quantity = quantityInput ? Number(quantityInput) : null
        const unitPriceInput = row.querySelector('.item-price').value.trim()
        const unitPriceMinor = unitPriceInput ? toMinor(unitPriceInput, currency, getSettings().locale) : null
        if (!name) throw new Error('Each line item needs a name.')
        if (quantity === null) throw new Error('Confirm each line item quantity before saving.')
        if (quantity !== null && (!Number.isFinite(quantity) || quantity <= 0)) throw new Error('Line item quantities must be positive.')
        if (unitPriceInput && unitPriceMinor === null) throw new Error('Enter a valid line item unit price.')
        if (!unitPriceInput) throw new Error('Confirm each line item unit price before saving.')
        return { name, quantity, unit: row.querySelector('.item-unit').value.trim() || null, unitPriceMinor }
      })

      if (!customerId && newCustomerName) customerId = addCustomer({ name: newCustomerName }).id

      const record = addEntry({
        type: card.querySelector('.transaction-type').value,
        date: today(),
        customerId,
        items,
        amountMinor,
        currency,
        paidMinor,
        dueDate,
        note: textarea.value.trim(),
        source: parsedSource === 'sample' ? 'manual' : parsedSource,
      })
      card.remove()
      parsed = parsed.filter((_transaction, index) => index !== Number(card.dataset.index))
      root.querySelector('#confirm-section').hidden = !root.querySelector('.confirm-card')
      updateRecentEntries()
      showToast('Transaction saved.', 'success', {
        label: 'Undo',
        onClick: () => {
          voidEntry(record.id)
          updateRecentEntries()
          showToast('Saved transaction was voided.', 'info')
        },
      })
    } catch (error) {
      errorNode.textContent = error.message
    }
  }

  root.addEventListener('click', (event) => {
    const saveButton = event.target.closest('.save-transaction')
    if (saveButton) saveCard(saveButton.closest('.confirm-card'))
    const discardButton = event.target.closest('.discard-transaction')
    if (discardButton) {
      discardButton.closest('.confirm-card').remove()
      root.querySelector('#confirm-section').hidden = !root.querySelector('.confirm-card')
    }
  })
  root.querySelector('#save-all-transactions').addEventListener('click', () => {
    root.querySelectorAll('.confirm-card').forEach((card) => saveCard(card))
  })
}
