import { getWhoOwesMe } from '../ledger/balances.js'
import { formatMoney } from '../ledger/money.js'
import { addCustomer, addEntry, findCustomers, getSettings, listEntries } from '../ledger/store.js'
import { parseNote } from '../ai/parseNote.js'
import {
  INFERENCE_MODES,
  getAIStatus,
  initDeviceModel,
  onAIStatusChange,
  runPrompt,
  toAIErrorMessage,
} from '../ai/hybrid.js'
import { displayName } from '../ui/names.js'

const today = () => new Date().toISOString().slice(0, 10)

function getOrCreateCustomer(name) {
  const existing = findCustomers().find((customer) => customer.name.toLocaleLowerCase() === name.toLocaleLowerCase())
  return existing ?? addCustomer({ name })
}

export function renderDevView() {
  const privateMode = getSettings().privateMode === true
  return `
    <section class="page-heading">
      <p class="eyebrow">DEVELOPER PREVIEW</p>
      <h1>Money and balances.</h1>
      <p class="page-intro">A temporary workspace for checking the ledger math and local storage.</p>
    </section>
    <section class="dev-panel card">
      <div>
        <p class="setup-label">SAMPLE DATA</p>
        <h2>See a few balances</h2>
        <p class="muted">This adds fictional customers and entries to this browser’s local TabTidy data.</p>
      </div>
      <button id="add-sample-entries" class="button button-primary" type="button">Add sample entries</button>
    </section>
    <section class="dev-panel card">
      <div>
        <p class="setup-label">ON-DEVICE MODEL</p>
        <h2>Prepare Chrome’s local model</h2>
        <p class="muted">Start this from the button. Chrome may need to download the model before it is ready.</p>
        <p id="device-model-status" class="model-status" role="status" aria-live="polite"></p>
      </div>
      <button id="initialize-device-model" class="button button-primary" type="button">Download on-device model</button>
    </section>
    <section class="dev-panel hybrid-test card">
      <div>
        <p class="setup-label">HYBRID REQUEST CHECK</p>
        <h2>Try each inference mode</h2>
        <p class="muted">Each button sends the prompt below. Cloud requests may be rejected until App Check is configured.${privateMode ? ' Private mode is on, so cloud modes are disabled.' : ''}</p>
      </div>
      <label class="prompt-label" for="hybrid-prompt">Test prompt</label>
      <textarea id="hybrid-prompt" class="input" rows="2">Reply with OK</textarea>
      <div class="mode-grid">
        ${Object.entries(INFERENCE_MODES).map(([name, mode]) => `
          <div class="mode-card">
          <button class="button button-secondary mode-test" type="button" data-mode="${mode}" ${privateMode && [INFERENCE_MODES.PREFER_IN_CLOUD, INFERENCE_MODES.ONLY_IN_CLOUD].includes(mode) ? 'disabled' : ''}>${name.replaceAll('_', ' ')}</button>
            <p class="mode-result muted" id="mode-result-${mode}" role="status" aria-live="polite">Not run</p>
          </div>
        `).join('')}
      </div>
    </section>
    <section class="dev-panel note-parse card">
      <div>
        <p class="setup-label">NOTE PARSING</p>
        <h2>Inspect structured transactions</h2>
        <p class="muted">The mock uses an invalid first response and a valid cloud-retry response. It never calls Firebase.</p>
      </div>
      <label class="prompt-label" for="parse-note-input">Business note</label>
      <textarea id="parse-note-input" class="input" rows="3">Sold 3 candles to Maria, $36, she'll pay Friday.</textarea>
      <div class="parse-actions">
        <button id="parse-note-live" class="button button-secondary" type="button">Parse with AI</button>
        <button id="parse-note-mock" class="button button-primary" type="button">Run mock validation and routing</button>
      </div>
      <pre id="parse-note-result" class="parse-result" role="status" aria-live="polite">No parse run yet.</pre>
    </section>
    <section class="dev-results" aria-live="polite" aria-labelledby="dev-results-title">
      <div class="section-heading"><div><p class="eyebrow">CURRENT TOTALS</p><h2 id="dev-results-title">Who owes me</h2></div><span id="entry-count" class="count-pill"></span></div>
      <div id="balance-list" class="balance-list"></div>
    </section>
  `
}

function paintBalances(root) {
  const entries = listEntries()
  const customers = findCustomers()
  const balances = getWhoOwesMe(entries, customers)
  root.querySelector('#entry-count').textContent = `${entries.length} active ${entries.length === 1 ? 'entry' : 'entries'}`
  root.querySelector('#balance-list').innerHTML = balances.length
    ? balances.map((balance) => `
      <article class="balance-row card">
        <div><h3>${displayName(balance.customerName)}</h3><p class="muted">${balance.currency} · still owed</p></div>
        <strong>${formatMoney(balance.balanceMinor, balance.currency)}</strong>
      </article>
    `).join('')
    : '<div class="empty-mini card"><p>No balances yet. Add sample entries to preview the totals.</p></div>'
}

export function bindDevView(root) {
  paintBalances(root)
  root.querySelector('#add-sample-entries').addEventListener('click', () => {
    const maria = getOrCreateCustomer('Maria Santos')
    const leo = getOrCreateCustomer('Leo Chen')

    addEntry({
      type: 'sale', date: today(), customerId: maria.id,
      items: [{ name: 'Handmade candles', quantity: 3, unit: 'each', unitPriceMinor: 1200 }],
      amountMinor: 3600, currency: 'USD', paidMinor: 1200, dueDate: null,
      note: 'Sample sale with a partial payment', source: 'manual',
    })
    addEntry({
      type: 'payment', date: today(), customerId: maria.id,
      items: [], amountMinor: 1000, currency: 'USD', paidMinor: 0, dueDate: null,
      note: 'Sample follow-up payment', source: 'manual',
    })
    addEntry({
      type: 'sale', date: today(), customerId: leo.id,
      items: [{ name: 'Gift baskets', quantity: 2, unit: 'each', unitPriceMinor: 1750 }],
      amountMinor: 3500, currency: 'USD', paidMinor: 0, dueDate: null,
      note: 'Sample sale', source: 'manual',
    })
    paintBalances(root)
  })

  const downloadButton = root.querySelector('#initialize-device-model')
  const downloadStatus = root.querySelector('#device-model-status')
  const renderDeviceStatus = (status) => {
    downloadStatus.textContent = status.state === 'on-device-ready'
      ? 'On-device model is ready.'
      : status.state === 'downloading'
        ? `Downloading on-device model: ${Math.round((status.progress ?? 0) * 100)}%`
        : 'On-device model is not initialized.'
  }
  const unsubscribe = onAIStatusChange(renderDeviceStatus)
  downloadButton.addEventListener('click', async () => {
    downloadButton.disabled = true
    downloadStatus.textContent = 'Starting the model download…'
    try {
      await initDeviceModel((progress) => {
        downloadStatus.textContent = `Downloading on-device model: ${Math.round(progress * 100)}%`
      })
      downloadStatus.textContent = 'On-device model is ready. No Gemini request was sent.'
    } catch (error) {
      downloadStatus.textContent = toAIErrorMessage(error)
      console.error('On-device model initialization failed:', error)
    } finally {
      downloadButton.disabled = false
    }
  })

  root.querySelectorAll('.mode-test').forEach((button) => {
    button.addEventListener('click', async () => {
      const result = root.querySelector(`#mode-result-${button.dataset.mode}`)
      const prompt = root.querySelector('#hybrid-prompt').value.trim()
      if (!prompt) {
        result.textContent = 'Enter a prompt before running this mode.'
        return
      }
      button.disabled = true
      result.textContent = 'Request in progress…'
      try {
        const response = await runPrompt({ prompt, mode: button.dataset.mode })
        result.textContent = `${response.text} · ${response.source} · ${response.ms} ms`
      } catch (error) {
        result.textContent = toAIErrorMessage(error)
        console.error(`Hybrid request failed for ${button.dataset.mode}:`, error)
      } finally {
        button.disabled = false
      }
    })
  })

  const parseInput = root.querySelector('#parse-note-input')
  const parseResult = root.querySelector('#parse-note-result')
  const liveParseButton = root.querySelector('#parse-note-live')
  liveParseButton.addEventListener('click', async () => {
    liveParseButton.disabled = true
    parseResult.textContent = 'Sending the note to the hybrid model…'
    try {
      const settings = getSettings()
      const result = await parseNote(parseInput.value, {
        today: today(),
        defaultCurrency: settings.defaultCurrency,
        locale: settings.locale,
        customers: findCustomers(),
        products: [],
        runModel: runPrompt,
        privateMode: settings.privateMode,
      })
      parseResult.textContent = JSON.stringify(result, null, 2)
    } catch (error) {
      parseResult.textContent = error.message
      console.error('Note parsing failed:', error)
    } finally {
      liveParseButton.disabled = false
    }
  })

  const mockButton = root.querySelector('#parse-note-mock')
  mockButton.addEventListener('click', async () => {
    mockButton.disabled = true
    parseResult.textContent = 'Running mock responses locally…'
    const mockCustomers = [{ id: 'mock-maria', name: 'Maria Santos', aliases: ['Maria'] }]
    const mockCalls = []
    const mockResponses = [
      { transactions: [{ type: 'transfer', customerName: 'Maria', items: [], totalAmount: 36, currency: null, amountPaid: 0, dueDate: null, ambiguities: [] }] },
      { transactions: [{ type: 'sale', customerName: 'Customer A', items: [{ name: 'candles', quantity: 3, unit: 'each', unitPrice: 12 }], totalAmount: 36, currency: null, amountPaid: 0, dueDate: null, ambiguities: [] }] },
    ]
    const mockRunner = async (request) => {
      mockCalls.push(request)
      const next = mockResponses.shift()
      return {
        text: JSON.stringify(next),
        source: request.mode === 'ONLY_IN_CLOUD' ? 'cloud' : 'on-device',
        ms: 8,
      }
    }

    try {
      const result = await parseNote(parseInput.value, {
        today: today(),
        defaultCurrency: 'USD',
        customers: mockCustomers,
        products: ['candles'],
        runModel: mockRunner,
      })
      parseResult.textContent = JSON.stringify({
        ...result,
        mockModelCalls: mockCalls.length,
        firebaseAIRequests: 0,
        cloudPromptContainsCustomerName: mockCalls[1]?.prompt.includes('Maria') ?? false,
      }, null, 2)
    } catch (error) {
      parseResult.textContent = error.message
      console.error('Mock note parsing demo failed:', error)
    } finally {
      mockButton.disabled = false
    }
  })

  renderDeviceStatus(getAIStatus())
  return unsubscribe
}
