import { clearAllData, getSettings } from '../ledger/store.js'
import { loadSampleData } from '../ledger/samples.js'
import { prepareCloudRetry } from '../ai/parseNote.js'
import { beginDemoBackup, restoreDemoBackup } from './tourStorage.js'
import { createTourRunner, estimateNarrationMs } from './tourRunner.js'
import { narration } from './narration.js'
import { showToast } from '../ui/toast.js'

const target = (name) => document.querySelector(`[data-tour="${name}"]`)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const MUTE_CHOICE_KEY = 'tabtidy.demo.muted'
const TOTAL_MS = narration.reduce((total, block) => total + estimateNarrationMs(block.caption), 0)
let activeWait
const pause = (ms) => activeWait ? activeWait(ms) : sleep(ms)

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
  document.querySelectorAll('.tour-focus').forEach((current) => current.classList.remove('tour-focus'))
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

async function typeAcrossDuration(name, value, durationMs) {
  const node = required(name)
  focus(node)
  node.value = ''
  node.dispatchEvent(new Event('input', { bubbles: true }))
  const interval = Math.max(80, (durationMs * 0.82) / Math.max(1, value.length))
  for (const char of value) {
    node.value += char
    node.dispatchEvent(new Event('input', { bubbles: true }))
    await pause(interval)
  }
  return node
}

function focusPreviewPlaceholder(node) {
  document.querySelectorAll('.tour-focus').forEach((current) => current.classList.remove('tour-focus'))
  node.tabIndex = -1
  node.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
  node.classList.add('tour-focus')
  node.focus({ preventScroll: true })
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

async function prepareNoteForReview(text) {
  await typeInto('note-input', text)
  await click('sample-result')
  await pause(350)
  // Bring the real confirmation card into view and leave it pending for the narration.
  focus(required('confirm-save'))
}

async function confirmPreparedNote(reviewMs = 1800) {
  await pause(reviewMs)
  await click('confirm-save')
}

async function savePreparedNote(text, { reviewMs = 1800 } = {}) {
  await prepareNoteForReview(text)
  await confirmPreparedNote(reviewMs)
}

function openCaptionBar(recording) {
  const bar = document.createElement('dialog')
  bar.className = 'demo-tour-bar'
  if (recording) bar.classList.add('recording-mode')
  bar.setAttribute('role', 'region')
  bar.setAttribute('aria-label', 'TabTidy guided demo')
  bar.innerHTML = `
    <div class="demo-tour-copy" aria-live="polite" aria-atomic="true">
      <strong data-tour-title></strong><p data-tour-caption></p><p class="demo-tour-action-caption" data-tour-action-caption aria-live="polite" hidden></p>
    </div>
    <div class="demo-tour-meta"><span data-tour-time>0:00 elapsed</span><div class="demo-tour-progress" role="progressbar" aria-label="Demo progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-tour-progress></span></div></div>
    <div class="demo-tour-controls"><button type="button" data-tour-pause>Pause</button><button type="button" data-tour-skip>Skip step</button><button type="button" data-tour-mute aria-pressed="false">Mute</button><label class="demo-volume">Volume <input type="range" min="0" max="1" step="0.05" value="0.8" data-tour-volume aria-label="Narration volume"></label><button type="button" data-tour-stop>Stop</button></div>
  `
  document.body.append(bar)
  bar.show()
  activeBar = bar
  return { bar }
}

let active = false

function getRememberedMute() {
  try { return localStorage.getItem(MUTE_CHOICE_KEY) === 'true' } catch { return false }
}

function rememberMute(value) {
  try { localStorage.setItem(MUTE_CHOICE_KEY, String(Boolean(value))) } catch { /* captions still provide the full tour */ }
}

function setActionCaption(bar, message) {
  const caption = bar.querySelector('[data-tour-action-caption]')
  caption.textContent = message
  caption.hidden = !message
}

export function formatTourStepTitle(step, blockIndex, recording = false) {
  const heading = `${step.id.toUpperCase()} · ${step.title}`
  return recording ? heading : `${heading} · narration ${blockIndex + 1} of ${narration.length}`
}

export async function startDemoTour({ muted = getRememberedMute(), recording = false } = {}) {
  if (active) return
  active = true
  try {
    beginDemoBackup()
    clearAllData()
    window.dispatchEvent(new Event('tabtidy:demo-refresh'))
  } catch (error) {
    try { restoreDemoBackup() } catch (restoreError) { console.error('Could not restore data after demo setup failed:', restoreError) }
    active = false
    console.error('Could not safely start the demo tour:', error)
    return
  }

  const { bar } = openCaptionBar(recording)
  const started = Date.now()
  let runner
  const steps = [
    { id: 'a', title: 'Private by design', run: async ({ durationMs }) => { await go('log'); await typeAcrossDuration('note-input', 'Sold 3 candles to Maria, $36, she will pay Friday', durationMs) } },
    { id: 'b', title: 'Log a sale', run: async ({ waitForCue }) => {
      await waitForCue('review-card')
      await click('sample-result')
      focus(required('confirm-save'))
      await waitForCue('save-sale')
      await click('confirm-save')
    } },
    { id: 'c', title: 'Payments and currencies', run: async () => {
      loadSampleData()
      await savePreparedNote('Payment received from Maria, $12')
      await savePreparedNote('Sold two planners to Anika Rao, EUR 48')
    } },
    { id: 'd', title: 'You decide what leaves', run: async ({ waitForCue, wait }) => {
      const note = 'Sold an item to Zoe Rivera, call 415-555-0198'
      await typeInto('note-input', note)
      const redacted = prepareCloudRetry(note, [])
      await waitForCue('show-preview')
      const result = new Promise((resolve) => window.dispatchEvent(new CustomEvent('tabtidy:demo-preview', { detail: { preview: { text: redacted.note, reasons: ['Prepared demo preview. No request will be sent.'] }, resolve } })))
      const placeholders = [...document.querySelectorAll('.cloud-preview mark')]
      await waitForCue('focus-name')
      if (placeholders[0]) focusPreviewPlaceholder(placeholders[0])
      await waitForCue('focus-number')
      if (placeholders[1]) focusPreviewPlaceholder(placeholders[1])
      await waitForCue('cancel-preview')
      const cancel = target('preview-cancel')
      if (cancel) {
        cancel.click()
        await result
        setActionCaption(bar, 'Nothing was sent.')
        await wait(2000)
        setActionCaption(bar, '')
      }
    } },
    { id: 'e', title: 'Ledger details', run: async () => {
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
    { id: 'f', title: 'People and balances', run: async () => {
      await go('people'); await click('record-payment')
      const form = required('record-payment-form')
      const amount = form.elements.amount; focus(amount); amount.value = '5'; amount.dispatchEvent(new Event('input', { bubbles: true }))
      const submit = form.querySelector('[type="submit"]'); if (!submit) throw new Error('Missing payment submit button')
      await clickNode(submit)
    } },
    { id: 'g', title: 'Reports at a glance', run: async () => {
      await go('reports'); const button = required('write-report-summary'); focus(button)
    } },
    { id: 'h', title: 'Private mode', run: async ({ waitForCue }) => {
      await go('settings'); const toggle = required('private-mode-toggle'); focus(toggle)
      if (!getSettings().privateMode) toggle.click()
      await waitForCue('private-mode-off')
      if (getSettings().privateMode) toggle.click()
    } },
    { id: 'i', title: 'How this ran', run: async ({ waitForCue }) => {
      const chip = document.querySelector('#status-chip'); if (!chip) throw new Error('Missing AI status chip')
      window.dispatchEvent(new CustomEvent('tabtidy:sample-session', { detail: { active: true } }))
      focus(chip); chip.click(); await pause(300)
      const close = document.querySelector('#close-ai-details'); if (!close) throw new Error('Missing session panel close button')
      await waitForCue('close-session-panel')
      close.click()
      window.dispatchEvent(new CustomEvent('tabtidy:sample-session', { detail: { active: false } }))
    } },
    { id: 'j', title: 'Your records, your call', run: async () => {
      await go('settings')
      const jsonButton = required('export-json')
      const csvButton = required('export-csv')
      focus(jsonButton)
      csvButton.classList.add('tour-focus')
      showToast('Demo export preview ready. No file was downloaded.', 'success')
      setActionCaption(bar, 'Export JSON and Export CSV are highlighted. No download was started.')
    } },
  ]

  runner = createTourRunner(steps, narration, {
    muted,
    volume: Number(bar.querySelector('[data-tour-volume]').value),
    devMode: import.meta.env.DEV,
    onBlock: (block, index, total) => {
      bar.querySelector('[data-tour-caption]').textContent = block.caption
      setActionCaption(bar, '')
      bar.querySelector('[data-tour-title]').textContent = recording ? '' : `Narration ${index + 1} of ${total}`
      const percent = Math.round((index / total) * 100)
      bar.querySelector('[role="progressbar"]').setAttribute('aria-valuenow', String(percent))
      bar.querySelector('[data-tour-progress]').style.width = `${percent}%`
    },
    onStep: (step, _stepIndex, _count, blockIndex) => {
      bar.querySelector('[data-tour-title]').textContent = formatTourStepTitle(step, blockIndex, recording)
    },
    onElapsed: (elapsed) => {
      const seconds = Math.floor(elapsed / 1000)
      bar.querySelector('[data-tour-time]').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} elapsed`
      const progress = Math.min(100, Math.round((elapsed / TOTAL_MS) * 100))
      bar.querySelector('[role="progressbar"]').setAttribute('aria-valuenow', String(progress))
      bar.querySelector('[data-tour-progress]').style.width = `${progress}%`
    },
    onMuteChange: (value) => {
      rememberMute(value)
      const button = bar.querySelector('[data-tour-mute]')
      button.textContent = value ? 'Unmute' : 'Mute'
      button.setAttribute('aria-pressed', String(value))
    },
    onSkip: () => {
      document.querySelectorAll('dialog[open]:not(.demo-tour-bar)').forEach((dialog) => dialog.close())
      window.dispatchEvent(new CustomEvent('tabtidy:sample-session', { detail: { active: false } }))
    },
    onStop: () => {
      document.querySelectorAll('dialog[open]:not(.demo-tour-bar)').forEach((dialog) => dialog.close())
      window.dispatchEvent(new CustomEvent('tabtidy:sample-session', { detail: { active: false } }))
    },
    finalHoldMs: recording ? 2000 : 0,
    onFinish: () => {
      bar.querySelector('[role="progressbar"]').setAttribute('aria-valuenow', '100')
      bar.querySelector('[data-tour-progress]').style.width = '100%'
      restoreDemoBackup()
      window.dispatchEvent(new CustomEvent('tabtidy:sample-session', { detail: { active: false } }))
      document.querySelectorAll('dialog[open]:not(.demo-tour-bar)').forEach((dialog) => dialog.close())
      document.querySelectorAll('.tour-focus').forEach((node) => node.classList.remove('tour-focus'))
      bar.close()
      bar.remove()
      activeBar = null
      activeWait = null
      active = false
      location.hash = '#log'
      window.dispatchEvent(new Event('tabtidy:demo-refresh'))
      window.dispatchEvent(new Event('tabtidy:data-change'))
      if (Date.now() - started > TOTAL_MS + 30_000) console.info('Demo tour exceeded its narration-based duration estimate.')
    },
  })

  const pauseButton = bar.querySelector('[data-tour-pause]')
  pauseButton.addEventListener('click', () => {
    if (runner.paused) { runner.resume(); pauseButton.textContent = 'Pause' }
    else { runner.pause(); pauseButton.textContent = 'Resume' }
  })
  bar.querySelector('[data-tour-skip]').addEventListener('click', () => runner.skipStep())
  const muteButton = bar.querySelector('[data-tour-mute]')
  muteButton.textContent = muted ? 'Unmute' : 'Mute'
  muteButton.setAttribute('aria-pressed', String(Boolean(muted)))
  muteButton.addEventListener('click', () => runner.setMuted(!runner.muted))
  bar.querySelector('[data-tour-volume]').addEventListener('input', (event) => runner.setVolume(event.currentTarget.value))
  bar.querySelector('[data-tour-stop]').addEventListener('click', () => runner.stop())
  const onKey = (event) => { if (event.key === 'Escape') runner.stop() }
  window.addEventListener('keydown', onKey)
  activeWait = runner.wait
  if (recording) {
    void runner.prime()
    bar.querySelector('[data-tour-title]').textContent = 'Recording mode'
    for (let seconds = 3; seconds > 0; seconds -= 1) {
      bar.querySelector('[data-tour-caption]').textContent = `Starting in ${seconds}…`
      try { await pause(1000) } catch { break }
    }
    bar.classList.add('recording-active')
  }
  const finish = runner.start()
  finish.finally(() => window.removeEventListener('keydown', onKey))
}

async function clickNode(node) {
  focus(node); await pause(250); node.click(); await pause(450)
}

export function startDemoTourFromUrl() {
  const url = new URL(location.href)
  if (url.searchParams.get('demo') !== '1') return
  const recording = url.searchParams.get('rec') === '1'
  url.searchParams.delete('demo')
  history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  const overlay = document.createElement('div')
  overlay.className = 'demo-start-overlay'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-labelledby', 'demo-start-title')
  overlay.innerHTML = `<div class="demo-start-card"><p class="eyebrow">TABTIDY GUIDED TOUR</p><h2 id="demo-start-title">Ready for the demo?</h2><p>Choose narration or captions only. Your real data is backed up and restored when the tour ends.</p><div class="button-row"><button type="button" class="button button-primary" data-start-sound>Start demo with sound</button><button type="button" class="button button-secondary" data-start-muted>Start without sound</button></div></div>`
  document.body.append(overlay)
  overlay.querySelector('[data-start-sound]').addEventListener('click', () => {
    rememberMute(false); overlay.remove(); startDemoTour({ muted: false, recording })
  })
  overlay.querySelector('[data-start-muted]').addEventListener('click', () => {
    rememberMute(true); overlay.remove(); startDemoTour({ muted: true, recording })
  })
}
