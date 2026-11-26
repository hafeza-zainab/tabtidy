import './styles/tokens.css'
import './styles/app.css'
import { createModal } from './ui/modal.js'
import { showToast } from './ui/toast.js'
import { renderView } from './views/index.js'
import { bindDevView, renderDevView } from './views/dev.js'
import { geminiModel } from './firebase.js'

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
          <span>Cloud only</span>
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
  const route = routeFromHash()
  navRoot.querySelectorAll('.nav-link').forEach((link) => {
    if (link.dataset.route === route) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  })

  viewRoot.innerHTML = route === 'dev' ? renderDevView() : renderView(route)
  viewRoot.focus({ preventScroll: true })
  bindViewActions(route)
}

function bindViewActions(route) {
  if (route === 'dev') {
    bindDevView(viewRoot)
    return
  }
  viewRoot.querySelectorAll('[data-navigate]').forEach((button) => {
    button.addEventListener('click', () => { location.hash = button.dataset.navigate })
  })

  if (route === 'settings') {
    const testButton = viewRoot.querySelector('#gemini-test')
    const result = viewRoot.querySelector('#gemini-result')
    testButton.addEventListener('click', async () => {
      testButton.disabled = true
      result.textContent = 'Contacting Gemini…'
      try {
        const response = await geminiModel.generateContent('Reply with OK')
        result.textContent = response.response.text()
        showToast('Gemini replied successfully.', 'success')
      } catch (error) {
        result.textContent = 'Could not reach Gemini. Check your connection and Firebase setup.'
        console.error('Gemini connection check failed:', error)
      } finally {
        testButton.disabled = false
      }
    })
  }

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
if (!location.hash) location.hash = '#log'
navigate()

document.querySelector('#status-chip').addEventListener('click', () => {
  showToast('Cloud AI is available. On-device status will appear here soon.')
})
