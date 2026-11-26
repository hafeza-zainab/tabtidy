import { clearAllData, exportCSV, exportJSON, getSettings, importJSON, saveSettings } from '../ledger/store.js'
import { loadSampleData } from '../ledger/samples.js'
import { TRANSACTION_SCHEMA } from '../ai/parseNote.js'

export function renderSettingsView() {
  const privateMode = getSettings().privateMode === true
  return `
    <section class="page-heading">
      <p class="eyebrow">YOUR WORKSPACE</p><h1>Make it yours.</h1>
      <p class="page-intro">Manage privacy and move a copy of your local TabTidy records.</p>
    </section>
    <section class="settings-card card">
      <p class="setup-label">PRIVACY</p><h2>Private mode</h2>
      <label class="private-toggle"><input id="private-mode-toggle" type="checkbox" data-tour="private-mode-toggle" ${privateMode ? 'checked' : ''}><span>Keep all AI requests on this device</span></label>
      <p id="private-mode-explanation" class="muted">${privateMode ? 'Private mode is on. Cloud actions are disabled; parsing uses ONLY_ON_DEVICE.' : 'When enabled, every AI request uses ONLY_ON_DEVICE and cloud actions are disabled.'}</p>
    </section>
    <section class="settings-card card">
      <p class="setup-label">GEMINI CONNECTION</p><h2>Firebase AI Logic</h2>
      <p class="muted">Test the cloud connection when your Firebase App Check setup is ready.</p>
      <div class="button-row"><button class="button button-primary" id="gemini-test" type="button" ${privateMode ? 'disabled' : ''}>Test connection</button><button class="button button-secondary" id="warmup-device" type="button">Prepare on-device model</button></div>
      <p id="gemini-result" class="muted" role="status" aria-live="polite">${privateMode ? 'Cloud test disabled while Private mode is on.' : 'Ready to send a small test prompt.'}</p>
      <p id="warmup-result" class="muted" role="status" aria-live="polite"></p>
    </section>
    <section class="settings-card card">
      <p class="setup-label">YOUR DATA</p><h2>Export and import</h2>
      <p class="muted">Exports include your local customers, entries, edit history, and settings. JSON import merges matching record IDs and adds new records.</p>
      <div class="button-row"><button class="button button-secondary" id="export-json" type="button" data-tour="export-json">Export JSON</button><button class="button button-secondary" id="export-csv" type="button" data-tour="export-csv">Export CSV</button><button class="button button-secondary" id="choose-json-import" type="button">Import JSON</button></div>
      <input id="json-import-file" type="file" accept="application/json,.json" hidden>
      <p id="data-transfer-status" class="muted" role="status" aria-live="polite"></p>
    </section>
    <section class="settings-card card">
      <p class="setup-label">DEMO</p><h2>Try TabTidy with sample records</h2>
      <p class="muted">Loads clearly labeled fictional customers and entries in USD and EUR. Clicking again won’t duplicate these samples.</p>
      <div class="button-row"><button class="button button-secondary" id="load-sample-data" type="button">Load sample data</button><button class="button button-secondary" id="clear-all-data" type="button">Clear all data</button></div>
      <p id="sample-data-status" class="muted" role="status" aria-live="polite"></p>
    </section>
  `
}

function downloadFile(contents, filename, mimeType) {
  const url = URL.createObjectURL(new Blob([contents], { type: mimeType }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

export function bindSettingsView(root, { initDeviceModel, toAIErrorMessage }) {
  const privateToggle = root.querySelector('#private-mode-toggle')
  privateToggle.addEventListener('change', () => {
    saveSettings({ privateMode: privateToggle.checked })
    const enabled = privateToggle.checked
    root.querySelector('#private-mode-explanation').textContent = enabled
      ? 'Private mode is on. Cloud actions are disabled; parsing uses ONLY_ON_DEVICE.'
      : 'Private mode is off. Cloud actions can run after the privacy preview and App Check approval.'
    root.querySelector('#gemini-test').disabled = enabled
    root.querySelector('#gemini-result').textContent = enabled ? 'Cloud test disabled while Private mode is on.' : 'Ready to send a small test prompt.'
  })
  const warmupButton = root.querySelector('#warmup-device')
  const warmupStatus = root.querySelector('#warmup-result')
  warmupButton.addEventListener('click', async () => {
    warmupButton.disabled = true
    warmupStatus.textContent = 'Preparing Chrome’s on-device model. The first download can take a while.'
    try {
      await initDeviceModel({ schema: TRANSACTION_SCHEMA, onProgress: (progress) => {
        warmupStatus.textContent = `Preparing on-device model: ${Math.round(progress * 100)}%`
      } })
      warmupStatus.textContent = 'On-device model is ready for note parsing.'
    } catch (error) {
      warmupStatus.textContent = toAIErrorMessage(error)
    } finally {
      warmupButton.disabled = false
    }
  })
  root.querySelector('#export-json').addEventListener('click', () => {
    downloadFile(exportJSON(), `tabtidy-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json')
  })
  root.querySelector('#export-csv').addEventListener('click', () => {
    downloadFile(exportCSV(), `tabtidy-entries-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8')
  })
  const fileInput = root.querySelector('#json-import-file')
  root.querySelector('#choose-json-import').addEventListener('click', () => fileInput.click())
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0]
    if (!file) return
    const status = root.querySelector('#data-transfer-status')
    try {
      const result = importJSON(await file.text())
      status.textContent = `Imported ${result.entriesImported} entries and ${result.customersImported} customers. Existing IDs were kept.`
    } catch (error) {
      status.textContent = `Import failed: ${error.message}`
    } finally {
      fileInput.value = ''
    }
  })
  root.querySelector('#load-sample-data').addEventListener('click', () => {
    const result = loadSampleData()
    root.querySelector('#sample-data-status').textContent = result.entriesAdded
      ? `Added ${result.customersAdded} fictional customers and ${result.entriesAdded} sample entries in USD and EUR.`
      : 'The sample customers and entries are already loaded.'
  })
  root.querySelector('#clear-all-data').addEventListener('click', () => {
    if (!window.confirm('Clear all TabTidy entries, customers, and settings from this browser? Export a backup first if you may need this data.')) return
    clearAllData()
    privateToggle.checked = false
    root.querySelector('#private-mode-explanation').textContent = 'Private mode is off. Cloud actions can run after the privacy preview and App Check approval.'
    root.querySelector('#gemini-test').disabled = false
    root.querySelector('#gemini-result').textContent = 'Ready to send a small test prompt.'
    root.querySelector('#data-transfer-status').textContent = ''
    root.querySelector('#sample-data-status').textContent = 'All local TabTidy data and settings were cleared.'
  })
}
