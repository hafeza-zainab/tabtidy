import './styles/tokens.css'
import './styles/app.css'
import { createModal } from './ui/modal.js'
import { showToast } from './ui/toast.js'
import { renderView } from './views/index.js'
import { bindDevView, renderDevView } from './views/dev.js'
import { bindLogView, renderLogView } from './views/log.js'
import { bindLedgerView } from './views/ledger.js'
import { bindPeopleView } from './views/people.js'
import { bindSettingsView } from './views/settings.js'
import { getAIStatus, onAIStatusChange, runPrompt, toAIErrorMessage } from './ai/hybrid.js'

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
      <div id="view-root" class="view-root" tabindex="-1"></div>
      <footer class="app-footer">A calmer way to keep the books.</footer>
    </main>
  </div>
  <div id="toast-root" class="toast-root" aria-live="polite" aria-atomic="true"></div>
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
  if (requested === 'dev') return 'dev'
  return routes.some(({ id }) => id === requested) ? requested : 'log'
}

function navigate() {
  cleanupView?.()
  const route = routeFromHash()
  navRoot.querySelectorAll('.nav-link').forEach((link) => {
    if (link.dataset.route === route) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  })

  viewRoot.innerHTML = route === 'dev' ? renderDevView() : route === 'log' ? renderLogView() : renderView(route)
  viewRoot.focus({ preventScroll: true })
  cleanupView = bindViewActions(route)
}

function bindViewActions(route) {
  if (route === 'dev') {
    return bindDevView(viewRoot)
  }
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
    bindSettingsView(viewRoot)
    const testButton = viewRoot.querySelector('#gemini-test')
    const result = viewRoot.querySelector('#gemini-result')
    testButton.addEventListener('click', async () => {
      testButton.disabled = true
      result.textContent = 'Contacting Gemini…'
      try {
        const response = await runPrompt({ prompt: 'Reply with OK', mode: 'ONLY_IN_CLOUD' })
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
    const openButton = viewRoot.querySelector('[data-open-modal]')
    openButton?.addEventListener('click', () => modal.open({
      title: 'Your reports are on the way',
      body: 'Once you add ledger entries, this space will show your totals and trends.',
      actionLabel: 'Got it',
    }))
  }
}

window.addEventListener('hashchange', navigate)
window.addEventListener('tabtidy:data-change', () => {
  if (['ledger', 'people'].includes(routeFromHash())) navigate()
})
if (!location.hash) location.hash = '#log'
navigate()

document.querySelector('#status-chip').addEventListener('click', () => {
  const status = getAIStatus()
  const message = status.state === 'on-device-ready'
    ? 'The on-device model is ready for private, single-turn prompts.'
    : status.state === 'downloading'
      ? `The on-device model is downloading (${Math.round((status.progress ?? 0) * 100)}%).`
      : 'On-device model is not ready. Cloud AI is available when Firebase setup allows it.'
  showToast(message)
})

function updateStatusChip(status) {
  const label = document.querySelector('#status-label')
  const chip = document.querySelector('#status-chip')
  if (!label || !chip) return
  const text = status.state === 'on-device-ready'
    ? 'On-device ready'
    : status.state === 'downloading'
      ? `Downloading ${Math.round((status.progress ?? 0) * 100)}%`
      : 'Cloud only'
  label.textContent = text
  chip.setAttribute('aria-label', `AI status: ${text}`)
}

onAIStatusChange(updateStatusChip)
