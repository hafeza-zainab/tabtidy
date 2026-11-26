import { exportCSV, exportJSON, importJSON } from '../ledger/store.js'

export function renderSettingsView() {
  return `
    <section class="page-heading">
      <p class="eyebrow">YOUR WORKSPACE</p><h1>Make it yours.</h1>
      <p class="page-intro">Manage privacy and move a copy of your local TabTidy records.</p>
    </section>
    <section class="settings-card card">
      <p class="setup-label">GEMINI CONNECTION</p><h2>Firebase AI Logic</h2>
      <p class="muted">Test the cloud connection when your Firebase App Check setup is ready.</p>
      <button class="button button-primary" id="gemini-test" type="button">Test connection</button>
      <p id="gemini-result" class="muted" role="status" aria-live="polite">Ready to send a small test prompt.</p>
    </section>
    <section class="settings-card card">
      <p class="setup-label">YOUR DATA</p><h2>Export and import</h2>
      <p class="muted">Exports include your local customers, entries, edit history, and settings. JSON import merges matching record IDs and adds new records.</p>
      <div class="button-row"><button class="button button-secondary" id="export-json" type="button">Export JSON</button><button class="button button-secondary" id="export-csv" type="button">Export CSV</button><button class="button button-secondary" id="choose-json-import" type="button">Import JSON</button></div>
      <input id="json-import-file" type="file" accept="application/json,.json" hidden>
      <p id="data-transfer-status" class="muted" role="status" aria-live="polite"></p>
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

export function bindSettingsView(root) {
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
}
