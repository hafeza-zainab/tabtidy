import { calculateReports, buildAggregateSummaryPrompt } from '../reports/data.js'
import { formatMoney } from '../ledger/money.js'
import { findCustomers, getSettings, listEntries } from '../ledger/store.js'
import { displayName } from '../ui/names.js'
import { recordCloudAvoided } from '../ai/sessionLog.js'

const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]))

function periodCards(rows) {
  if (!rows.length) return '<p class="empty-mini card">No activity in this period yet.</p>'
  return rows.map((row) => `
    <article class="report-currency-card card">
      <h3>${escapeHTML(row.currency)}</h3>
      <dl>
        <div><dt>Sales</dt><dd>${escapeHTML(formatMoney(row.salesMinor, row.currency))}</dd></div>
        <div><dt>Payments received</dt><dd>${escapeHTML(formatMoney(row.paymentsReceivedMinor, row.currency))}</dd></div>
        <div><dt>Expenses</dt><dd>${escapeHTML(formatMoney(row.expensesMinor, row.currency))}</dd></div>
        ${row.refundsMinor ? `<div><dt>Refunds</dt><dd>−${escapeHTML(formatMoney(row.refundsMinor, row.currency))}</dd></div>` : ''}
        <div class="report-net"><dt>Net after expenses and refunds</dt><dd>${escapeHTML(formatMoney(row.netMinor, row.currency))}</dd></div>
      </dl>
    </article>
  `).join('')
}

function topItemsRows(items, metric) {
  if (!items.length) return '<p class="empty-mini card">Add sales with line items to see item rankings.</p>'
  return items.map((item) => `
    <article class="report-rank-row card">
      <div><h3>${escapeHTML(item.name)}</h3><p class="muted">${escapeHTML(item.currency)}${item.unit ? ` · ${escapeHTML(item.unit)}` : ''}</p></div>
      <strong>${metric === 'quantity' ? `${escapeHTML(item.quantity)} ${escapeHTML(item.unit || 'units')}` : escapeHTML(formatMoney(item.revenueMinor, item.currency))}</strong>
    </article>
  `).join('')
}

export async function writeAggregateSummary(reports, { requestCloudApproval, runModel, privateMode = false, onRetry }) {
  if (privateMode) {
    recordCloudAvoided('Private mode blocked the Reports summary.')
    return { blocked: true }
  }
  const prompt = buildAggregateSummaryPrompt(reports)
  const approved = await requestCloudApproval({
    text: prompt,
    reasons: ['Only aggregate amounts and currency codes are included; customer names, item names, and notes are excluded.'],
  })
  if (!approved) {
    recordCloudAvoided('Reports summary declined at the privacy preview.')
    return { cancelled: true }
  }
  return runModel({ prompt, mode: 'ONLY_IN_CLOUD', onRetry })
}

export function renderReportsView() {
  const entries = listEntries()
  const customers = findCustomers()
  const reports = calculateReports(entries, customers)
  const privateMode = getSettings().privateMode === true
  const weekWindow = reports.windows.week
  const monthWindow = reports.windows.month
  const owing = reports.topOwes.length ? reports.topOwes.map((person) => `
    <article class="report-rank-row card"><div><h3>${escapeHTML(displayName(person.customerName))}</h3><p class="muted">Largest balance · ${escapeHTML(person.currency)}</p></div><strong>${escapeHTML(formatMoney(person.balanceMinor, person.currency))}</strong></article>
  `).join('') : '<p class="empty-mini card">No outstanding customer balances yet.</p>'
  const hasData = entries.length > 0

  return `
    <section class="page-heading">
      <p class="eyebrow">THE BIG PICTURE</p><h1>See how things are going.</h1>
      <p class="page-intro">Sales, payments, expenses, and outstanding balances, grouped by currency.</p>
    </section>
    <section class="report-section" aria-labelledby="week-report-heading">
      <div class="section-heading"><div><p class="eyebrow">THIS WEEK</p><h2 id="week-report-heading">${escapeHTML(weekWindow.from)} – ${escapeHTML(weekWindow.to)}</h2></div></div>
      <div class="report-currency-grid">${periodCards(reports.week)}</div>
    </section>
    <section class="report-section" aria-labelledby="month-report-heading">
      <div class="section-heading"><div><p class="eyebrow">THIS MONTH</p><h2 id="month-report-heading">${escapeHTML(monthWindow.from.slice(0, 7))}</h2></div></div>
      <div class="report-currency-grid">${periodCards(reports.month)}</div>
    </section>
    <section class="report-section" aria-labelledby="debtor-report-heading">
      <div class="section-heading"><div><p class="eyebrow">CUSTOMER BALANCES</p><h2 id="debtor-report-heading">Who owes the most</h2></div></div>
      <div class="report-rank-list">${owing}</div>
    </section>
    <section class="report-section report-item-grid">
      <div><div class="section-heading"><div><p class="eyebrow">PRODUCTS</p><h2>Top by quantity</h2></div></div><div class="report-rank-list">${topItemsRows(reports.topItemsByQuantity, 'quantity')}</div></div>
      <div><div class="section-heading"><div><p class="eyebrow">PRODUCTS</p><h2>Top by revenue</h2></div></div><div class="report-rank-list">${topItemsRows(reports.topItemsByRevenue, 'revenue')}</div></div>
    </section>
    <section class="report-summary-card card">
      <div><p class="setup-label">OPTIONAL CLOUD SUMMARY</p><h2>Write summary</h2><p class="muted">Only aggregate amounts and currency codes will be shown in the preview. No customer names, item names, or notes are sent.</p>${privateMode ? '<p class="report-privacy-status" role="status">Unavailable while Private mode is on.</p>' : ''}</div>
      <button id="write-report-summary" class="button button-primary" type="button" data-tour="write-report-summary" ${privateMode || !hasData ? 'disabled' : ''}>Write summary</button>
      <p id="report-summary-result" class="report-summary-result" role="status" aria-live="polite"></p>
    </section>
  `
}

export function bindReportsView(root, { runModel, requestCloudApproval }) {
  const button = root.querySelector('#write-report-summary')
  const result = root.querySelector('#report-summary-result')
  button.addEventListener('click', async () => {
    const settings = getSettings()
    if (settings.privateMode) {
      result.textContent = 'Private mode is on. No cloud request was sent.'
      button.disabled = true
      return
    }
    const reports = calculateReports(listEntries(), findCustomers())
    button.disabled = true
    result.textContent = 'Waiting for your privacy preview…'
    try {
      const response = await writeAggregateSummary(reports, {
        requestCloudApproval,
        runModel,
        privateMode: settings.privateMode,
        onRetry: () => { result.textContent = 'The cloud model is busy, retrying...' },
      })
      if (response.blocked) {
        result.textContent = 'Private mode is on. No cloud request was sent.'
        return
      }
      if (response.cancelled) {
        result.textContent = 'Summary cancelled. Nothing was sent.'
        return
      }
      result.textContent = response.text
    } catch (error) {
      result.textContent = error.message
    } finally {
      button.disabled = false
    }
  })
}
