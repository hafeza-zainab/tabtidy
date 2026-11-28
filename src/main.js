import './styles/tokens.css'
import './styles/app.css'
import { createModal } from './ui/modal.js'
import { showToast } from './ui/toast.js'
import { renderView } from './views/index.js'
import { bindLogView, renderLogView } from './views/log.js'
import { bindLedgerView } from './views/ledger.js'
import { bindPeopleView } from './views/people.js'
import { bindSettingsView } from './views/settings.js'
import { bindReportsView } from './views/reports.js'
import { getAIStatus, initDeviceModel, onAIStatusChange, runPrompt, toAIErrorMessage } from './ai/hybrid.js'
import { getSessionLog, onSessionLogChange } from './ai/sessionLog.js'
import { getSettings } from './ledger/store.js'
import { recoverInterruptedDemo } from './demo/tourStorage.js'
import { createSampleSession } from './demo/sampleSession.js'
import { startDemoTourFromUrl } from './demo/tour.js'

// Restore the user's pre-demo data before any view reads local storage.
try { recoverInterruptedDemo() } catch (error) { console.error('Could not recover interrupted demo data:', error) }
let demoSampleSessionActive = false

const appRoot = document.querySelector('#app')
const modal = createModal()

appRoot.innerHTML = `
  <div class="app-shell">
    <aside class="sidebar" aria-label="Main navigation">
      <a class="brand" href="#log" aria-label="TabTidy home">
        <span class="brand-mark" aria-hidden="true">t</span>
        <span>tabtidy</span>
      </a>
      <nav class="nav-list" id="main-nav"></nav>
      <div class="sidebar-note">
        <span class="privacy-dot" aria-hidden="true"></span>
        <span>Your books stay yours.</span>
      </div>
    </aside>
    <main class="main-column">
      <header class="topbar">
        <div class="mobile-brand"><span class="brand-mark" aria-hidden="true">t</span> tabtidy</div>
        <button class="status-chip" id="status-chip" type="button" aria-label="AI status: cloud only">
          <span class="status-dot" aria-hidden="true"></span>
          <span id="status-label">Cloud only</span>
        </button>
      </header>
      <aside class="first-run-note" id="first-run-note" role="note">
        On-device parsing needs desktop Chrome 139+, the Prompt API flag, and the model download. Without it, note parsing uses cloud only after the privacy preview is approved. Private mode needs the on-device model.
      </aside>
      <div id="view-root" class="view-root" tabindex="-1"></div>
      <footer class="app-footer">A calmer way to keep the books.</footer>
    </main>
  </div>
  <div id="toast-root" class="toast-root" aria-live="polite" aria-atomic="true"></div>
  <dialog id="ai-details-dialog" class="modal ai-details-dialog"><div class="modal-card"><button id="close-ai-details" class="modal-close" type="button" aria-label="Close">×</button><div id="ai-details-content"></div></div></dialog>
`

const routes = [
  { id: 'log', label: 'Log', icon: '＋' },
  { id: 'ledger', label: 'Ledger', icon: '▤' },
  { id: 'people', label: 'People', icon: '♧' },
  { id: 'reports', label: 'Reports', icon: '▥' },
  { id: 'settings', label: 'Settings', icon: '⚙' },
]

const navRoot = document.querySelector('#main-nav')
const viewRoot = document.querySelector('#view-root')
let cleanupView

navRoot.innerHTML = routes.map(({ id, label, icon }) => `
  <a class="nav-link" href="#${id}" data-route="${id}" ${id === 'log' ? 'aria-current="page"' : ''}>
    <span class="nav-icon" aria-hidden="true">${icon}</span><span>${label}</span>
  </a>
`).join('')

function routeFromHash() {
  const requested = location.hash.slice(1).split('/')[0]
  if (import.meta.env.DEV && requested === 'dev') return 'dev'
  return routes.some(({ id }) => id === requested) ? requested : 'log'
}

async function navigate() {
  cleanupView?.()
  const route = routeFromHash()
  navRoot.querySelectorAll('.nav-link').forEach((link) => {
    if (link.dataset.route === route) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  })

  if (import.meta.env.DEV && route === 'dev') {
    const devView = await import('./views/dev.js')
    if (routeFromHash() !== 'dev') return
    viewRoot.innerHTML = devView.renderDevView()
    viewRoot.focus({ preventScroll: true })
    cleanupView = devView.bindDevView(viewRoot)
    return
  }
  viewRoot.innerHTML = route === 'log' ? renderLogView() : renderView(route)
  viewRoot.focus({ preventScroll: true })
  cleanupView = bindViewActions(route)
}

function bindViewActions(route) {
  if (route === 'log') {
    bindLogView(viewRoot, {
      runModel: runPrompt,
      requestCloudApproval: (preview) => modal.confirmCloudPreview(preview),
      showToast,
    })
    return
  }
  viewRoot.querySelectorAll('[data-navigate]').forEach((button) => {
    button.addEventListener('click', () => { location.hash = button.dataset.navigate })
  })

  if (route === 'settings') {
    bindSettingsView(viewRoot, { initDeviceModel, toAIErrorMessage })
    const testButton = viewRoot.querySelector('#gemini-test')
    const result = viewRoot.querySelector('#gemini-result')
    testButton.addEventListener('click', async () => {
      testButton.disabled = true
      result.textContent = 'Contacting Gemini…'
      try {
        const response = await runPrompt({ prompt: 'Reply with OK', mode: 'ONLY_IN_CLOUD', onRetry: () => { result.textContent = 'The cloud model is busy, retrying...' } })
        result.textContent = `${response.text} (${response.source}, ${response.ms} ms)`
        showToast('Gemini replied successfully.', 'success')
      } catch (error) {
        result.textContent = toAIErrorMessage(error)
        console.error('Gemini connection check failed:', error)
      } finally {
        testButton.disabled = false
      }
    })
  }

  if (route === 'ledger') bindLedgerView(viewRoot)
  if (route === 'people') bindPeopleView(viewRoot)

  if (route === 'reports') {
    bindReportsView(viewRoot, {
      runModel: runPrompt,
      requestCloudApproval: (preview) => modal.confirmCloudPreview(preview),
    })
  }
}

window.addEventListener('hashchange', navigate)
window.addEventListener('tabtidy:demo-refresh', navigate)
window.addEventListener('tabtidy:data-change', () => {
  if (['ledger', 'people', 'reports'].includes(routeFromHash())) navigate()
})
if (!location.hash) location.hash = '#log'
navigate()
startDemoTourFromUrl()

window.addEventListener('tabtidy:demo-preview', async (event) => {
  const { preview, resolve } = event.detail ?? {}
  if (typeof resolve !== 'function') return
  try { resolve(await modal.confirmCloudPreview(preview)) }
  catch { resolve(false) }
})

function renderAIDetails() {
  const content = document.querySelector('#ai-details-content')
  const stats = demoSampleSessionActive ? createSampleSession() : getSessionLog()
  const settings = getSettings()
  const average = (value) => value == null ? '—' : `${value} ms`
  content.innerHTML = `
    <p class="eyebrow">AI SESSION</p><h2>How this ran</h2>
    ${demoSampleSessionActive ? '<p class="sample-session-banner">Sample session · illustrative rows, not real requests</p>' : ''}
    <div class="ai-session-stats">
      <p><span>On-device calls</span><strong>${stats.onDeviceCount}</strong><small>Average ${average(stats.onDeviceAverageMs)}</small></p>
      <p><span>Cloud calls</span><strong>${stats.cloudCount}</strong><small>Average ${average(stats.cloudAverageMs)}</small></p>
      <p><span>Cloud calls avoided</span><strong>${stats.cloudAvoidedCount}</strong><small>${settings.privateMode ? 'Private mode is active' : 'Includes declined previews'}</small></p>
    </div>
    <p class="muted privacy-note">${demoSampleSessionActive ? 'These sample rows are separate from the real session log and are never recorded as AI requests.' : 'Customer names are masked before any cloud call. Request text is not stored in this session log.'}</p>
    <h3>Last 10 requests</h3>
    ${stats.requests.length ? `<ol class="ai-request-list">${stats.requests.map((request) => `<li><span>${escapeHTML(request.path === 'cloud-retry' ? 'cloud (retry)' : request.path === 'cloud-backup' ? 'cloud (backup model)' : request.path.replaceAll('-', ' '))}</span><time>${escapeHTML(new Date(request.at).toLocaleTimeString())}</time><small>${escapeHTML(request.outcome)} · ${request.ms} ms</small></li>`).join('')}</ol>` : '<p class="muted">No AI requests recorded in this session.</p>'}
  `
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]))
}

const detailsDialog = document.querySelector('#ai-details-dialog')
window.addEventListener('tabtidy:sample-session', (event) => {
  demoSampleSessionActive = event.detail?.active === true
  if (detailsDialog.open) renderAIDetails()
})
document.querySelector('#status-chip').addEventListener('click', () => {
  renderAIDetails()
  detailsDialog.showModal()
})
document.querySelector('#close-ai-details').addEventListener('click', () => detailsDialog.close())
onSessionLogChange(() => { if (detailsDialog.open) renderAIDetails() })

function updateStatusChip(status) {
  const label = document.querySelector('#status-label')
  const chip = document.querySelector('#status-chip')
  const firstRunNote = document.querySelector('#first-run-note')
  if (!label || !chip) return
  const privateMode = getSettings().privateMode === true
  const text = privateMode
    ? 'Private mode'
    : status.state === 'on-device-ready'
    ? 'On-device ready'
    : status.state === 'downloading'
      ? `Downloading ${Math.round((status.progress ?? 0) * 100)}%`
      : 'Cloud only'
  label.textContent = text
  chip.setAttribute('aria-label', `AI status: ${text}`)
  if (firstRunNote) {
    firstRunNote.hidden = !privateMode && status.state === 'on-device-ready'
    if (status.state === 'downloading') {
      firstRunNote.textContent = `Preparing the on-device model: ${Math.round((status.progress ?? 0) * 100)}%. Until it is ready, note parsing uses cloud only after the privacy preview is approved. Private mode needs the on-device model.`
    } else if (privateMode) {
      firstRunNote.textContent = 'Private mode is on. Cloud requests are disabled; parsing needs the on-device model in this browser.'
    } else {
      firstRunNote.textContent = 'On-device parsing needs desktop Chrome 139+, the Prompt API flag, and the model download. Without it, note parsing uses cloud only after the privacy preview is approved. Private mode needs the on-device model.'
    }
  }
}

onAIStatusChange(updateStatusChip)
window.addEventListener('tabtidy:data-change', () => updateStatusChip(getAIStatus()))
