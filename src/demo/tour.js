import { clearAllData, getSettings } from '../ledger/store.js'
import { loadSampleData } from '../ledger/samples.js'
import { prepareCloudRetry } from '../ai/parseNote.js'
import { beginDemoBackup, restoreDemoBackup } from './tourStorage.js'
import { createTourRunner } from './tourRunner.js'

const target = (name) => document.querySelector(`[data-tour="${name}"]`)
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const TOTAL_MS = 134_000

function required(name) {
  const node = target(name)
  if (!node) throw new Error(`Missing [data-tour="${name}"]`)
  return node
}

let activeBar

function focus(node) {
  const openDialog = document.querySelector('dialog[open]:not(.demo-tour-bar)')
  if (activeBar && openDialog) {
    activeBar.close()
    activeBar.show()
  }
  node.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
  node.classList.add('tour-focus')
  node.focus?.({ preventScroll: true })
}

async function typeInto(name, value) {
  const node = required(name)
  focus(node)
  node.value = ''
  node.dispatchEvent(new Event('input', { bubbles: true }))
  for (const char of value) {
    node.value += char
    node.dispatchEvent(new Event('input', { bubbles: true }))
    await pause(12)
  }
  return node
}

async function click(name) {
  const node = required(name)
  focus(node)
  await pause(250)
  node.click()
  await pause(350)
  return node
}

async function go(route) {
  const link = document.querySelector(`[data-route="${route}"]`)
  if (!link) throw new Error(`Missing navigation link for ${route}`)
  if (location.hash !== `#${route}`) {
    link.click()
    await pause(350)
  }
}

async function savePreparedNote(text) {
  await typeInto('note-input', text)
  await click('sample-result')
  await pause(350)
  await click('confirm-save')
}

function openCaptionBar() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const bar = document.createElement('dialog')
  bar.className = 'demo-tour-bar'
  bar.setAttribute('role', 'region')
  bar.setAttribute('aria-label', 'TabTidy guided demo')
  bar.innerHTML = `
    <div class="demo-tour-copy" aria-live="polite" aria-atomic="true">
      <strong data-tour-title></strong><p data-tour-caption></p>
    </div>
    <div class="demo-tour-meta"><span data-tour-time>0:00 elapsed</span><div class="demo-tour-progress" role="progressbar" aria-label="Demo progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-tour-progress></span></div></div>
    <div class="demo-tour-controls"><button type="button" data-tour-pause>Pause</button><button type="button" data-tour-skip>Skip step</button><button type="button" data-tour-stop>Stop</button></div>
  `
  document.body.append(bar)
  bar.show()
  activeBar = bar
  const setCaption = (title, caption, index, total) => {
    bar.querySelector('[data-tour-title]').textContent = `${index + 1} / ${total} · ${title}`
    bar.querySelector('[data-tour-caption]').textContent = caption
    const progress = Math.round((index / total) * 100)
    bar.querySelector('[role="progressbar"]').setAttribute('aria-valuenow', String(progress))
    bar.querySelector('[data-tour-progress]').style.width = `${progress}%`
  }
  return { bar, setCaption, reduced }
}

let active = false

export function startDemoTour() {
  if (active) return
  active = true
  try {
    beginDemoBackup()
    clearAllData()
    loadSampleData()
  } catch (error) {
    try { restoreDemoBackup() } catch (restoreError) { console.error('Could not restore data after demo setup failed:', restoreError) }
    active = false
    console.error('Could not safely start the demo tour:', error)
    return
  }

  const { bar, setCaption } = openCaptionBar()
  const started = Date.now()
  let cumulative = 0
  let runner
  const steps = [
    { title: 'Private by design', caption: 'TabTidy helps tiny and home businesses keep simple books. Your records stay in this browser.', durationMs: 10_000, run: async () => {} },
    { title: 'Log a sale', caption: 'We type into the real Log form, then use a prepared result so this demo is instant and offline.', durationMs: 18_000, run: async () => { await go('log'); await savePreparedNote('Sold 3 candles to Maria, $36, she will pay Friday') } },
    { title: 'Payments and currencies', caption: 'Record a received payment and a EUR sale. TabTidy keeps each currency separate.', durationMs: 16_000, run: async () => { await savePreparedNote('Payment received from Maria, $12'); await savePreparedNote('Sold two planners to Anika Rao, EUR 48') } },
    { title: 'You decide what leaves', caption: 'A new name and phone number are masked locally. This preview is cancelled; nothing is sent.', durationMs: 16_000, run: async () => {
      const note = 'Sold an item to Zoe Rivera, call 415-555-0198'
      await typeInto('note-input', note)
      const redacted = prepareCloudRetry(note, [])
      const result = new Promise((resolve) => window.dispatchEvent(new CustomEvent('tabtidy:demo-preview', { detail: { preview: { text: redacted.note, reasons: ['Prepared demo preview. No request will be sent.'] }, resolve } })))
      await pause(300)
      await click('preview-cancel')
      await result
      document.body.append(bar)
      bar.querySelector('[data-tour-caption]').textContent = 'Cancelled. Nothing was sent.'
    } },
    { title: 'Ledger details', caption: 'Filter entries by currency, open a real entry, save an edit to create history, then void an entry.', durationMs: 16_000, run: async () => {
      await go('ledger')
      const currency = required('ledger-currency-filter')
      focus(currency); currency.value = 'USD'; currency.dispatchEvent(new Event('change', { bubbles: true }))
      await click('entry-details'); await click('edit-entry')
      const note = document.querySelector('#entry-edit-form [name="note"]')
      if (!note) throw new Error('Missing entry note editor')
      focus(note); note.value += ' · demo edit'; note.dispatchEvent(new Event('input', { bubbles: true }))
      await click('save-entry-edit'); await pause(450)
      await click('entry-details')
      const voidButton = target('void-entry')
      if (!voidButton) throw new Error('Missing entry void action')
      const confirm = window.confirm
      window.confirm = () => true
      try { await click('void-entry') } finally { window.confirm = confirm }
      await pause(300)
    } },
    { title: 'People and balances', caption: 'Balances remain grouped by currency. Record a payment using the customer’s actual payment form.', durationMs: 14_000, run: async () => {
      await go('people'); await click('record-payment')
      const form = required('record-payment-form')
      const amount = form.elements.amount; focus(amount); amount.value = '5'; amount.dispatchEvent(new Event('input', { bubbles: true }))
      const submit = form.querySelector('[type="submit"]'); if (!submit) throw new Error('Missing payment submit button')
      await clickNode(submit)
    } },
    { title: 'Reports at a glance', caption: 'Weekly and monthly totals, balances, and item rankings stay grouped by currency. We will not send this report.', durationMs: 12_000, run: async () => {
      await go('reports'); const button = required('write-report-summary'); focus(button)
    } },
    { title: 'Private mode', caption: 'Private mode forces local inference and disables cloud actions. We turn it on, then restore it to off.', durationMs: 10_000, run: async () => {
      await go('settings'); const toggle = required('private-mode-toggle'); focus(toggle)
      if (!getSettings().privateMode) toggle.click()
      await pause(450)
      if (getSettings().privateMode) toggle.click()
    } },
    { title: 'How this ran', caption: 'This panel shows only real session activity. The tour uses prepared samples and adds no fake AI rows.', durationMs: 12_000, run: async () => {
      const chip = document.querySelector('#status-chip'); if (!chip) throw new Error('Missing AI status chip')
      focus(chip); chip.click(); await pause(300)
      const close = document.querySelector('#close-ai-details'); if (!close) throw new Error('Missing session panel close button')
      await pause(1800); close.click()
    } },
    { title: 'Your records, your call', caption: 'Export JSON or CSV whenever you need a backup. TabTidy is for tiny and home businesses; hybrid AI keeps routine notes local and asks before cloud use.', durationMs: 10_000, run: async () => {
      await go('settings'); await click('export-json')
    } },
  ]

  // Keep the total close to the intended 2.5–3 minute window, including UI actions.
  cumulative = steps.reduce((sum, step) => sum + step.durationMs, 0)
  runner = createTourRunner(steps, {
    onStep: (step, index, total) => {
      setCaption(step.title, step.caption, index, total)
      const progress = Math.round((steps.slice(0, index).reduce((sum, item) => sum + item.durationMs, 0) / cumulative) * 100)
      bar.querySelector('[role="progressbar"]').setAttribute('aria-valuenow', String(progress))
    },
    onElapsed: (elapsed) => {
      const seconds = Math.floor(elapsed / 1000)
      bar.querySelector('[data-tour-time]').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} elapsed`
      const progress = Math.min(100, Math.round((elapsed / TOTAL_MS) * 100))
      bar.querySelector('[role="progressbar"]').setAttribute('aria-valuenow', String(progress))
      bar.querySelector('[data-tour-progress]').style.width = `${progress}%`
    },
    onFinish: () => {
      restoreDemoBackup()
      document.querySelectorAll('dialog[open]:not(.demo-tour-bar)').forEach((dialog) => dialog.close())
      document.querySelectorAll('.tour-focus').forEach((node) => node.classList.remove('tour-focus'))
      bar.remove()
      activeBar = null
      active = false
      location.hash = '#log'
      window.dispatchEvent(new Event('tabtidy:data-change'))
      if (Date.now() - started > TOTAL_MS + 20_000) console.info('Demo tour took longer than its 2.5–3 minute target.')
    },
  })

  const pauseButton = bar.querySelector('[data-tour-pause]')
  pauseButton.addEventListener('click', () => {
    if (runner.paused) { runner.resume(); pauseButton.textContent = 'Pause' }
    else { runner.pause(); pauseButton.textContent = 'Resume' }
  })
  bar.querySelector('[data-tour-skip]').addEventListener('click', () => runner.skipStep())
  bar.querySelector('[data-tour-stop]').addEventListener('click', () => runner.stop())
  const onKey = (event) => { if (event.key === 'Escape') runner.stop() }
  window.addEventListener('keydown', onKey)
  const finish = runner.start()
  finish.finally(() => window.removeEventListener('keydown', onKey))
}

async function clickNode(node) {
  focus(node); await pause(250); node.click(); await pause(450)
}

export function startDemoTourFromUrl() {
  const url = new URL(location.href)
  if (url.searchParams.get('demo') !== '1') return
  url.searchParams.delete('demo')
  history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  setTimeout(startDemoTour, 100)
}
