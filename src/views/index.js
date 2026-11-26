import { renderLedgerView } from './ledger.js'
import { renderPeopleView } from './people.js'
import { renderSettingsView } from './settings.js'
import { renderReportsView } from './reports.js'

const pageCopy = {
  log: {
    eyebrow: 'THE DAILY LOG',
    title: 'Your business, in a few words.',
    intro: 'A simple place to keep track of what came in, what went out, and what’s still owed.',
    icon: '✳',
    message: 'Your ledger is ready when you are.',
    detail: 'Add your first note and your day-to-day records can live in one tidy place.',
    action: 'Open settings',
    target: 'settings',
  },
  ledger: {
    eyebrow: 'THE LEDGER',
    title: 'Everything, accounted for.',
    intro: 'Your sales, payments, and expenses will come together here.',
    icon: '▤',
    message: 'Nothing in the ledger yet.',
    detail: 'When you’re ready, start with a note about a sale or expense.',
    action: 'Go to Log',
    target: 'log',
  },
  people: {
    eyebrow: 'YOUR PEOPLE',
    title: 'Keep good company.',
    intro: 'A clear view of the people you work with and what’s outstanding.',
    icon: '♧',
    message: 'Your customer list is just getting started.',
    detail: 'People will appear here as you add them to your records.',
    action: 'Go to Log',
    target: 'log',
  },
  reports: {
    eyebrow: 'THE BIG PICTURE',
    title: 'See how things are going.',
    intro: 'A thoughtful snapshot of your business, month by month.',
    icon: '▥',
    message: 'Your first report is taking shape.',
    detail: 'Add a few entries to see totals, trends, and who owes you.',
    action: 'See what’s next',
    target: 'reports',
  },
  settings: {
    eyebrow: 'YOUR WORKSPACE',
    title: 'Make it yours.',
    intro: 'A few simple choices to help TabTidy feel right for your business.',
    icon: '☼',
    message: 'Your setup is ready for a quick check.',
    detail: 'Try the Firebase connection check to confirm the Gemini setup responds.',
    action: 'Test Gemini connection',
    target: 'gemini-test',
  },
}

export function renderView(route) {
  if (route === 'ledger') return renderLedgerView()
  if (route === 'people') return renderPeopleView()
  if (route === 'settings') return renderSettingsView()
  if (route === 'reports') return renderReportsView()
  const page = pageCopy[route] ?? pageCopy.log
  const action = route === 'settings'
    ? `<button class="button button-primary" id="gemini-test" type="button">Test connection</button>`
    : route === 'reports'
      ? `<button class="button button-secondary" data-open-modal type="button">${page.action}</button>`
      : `<button class="button button-secondary" data-navigate="${page.target}" type="button">${page.action}</button>`

  return `
    <section class="page-heading">
      <p class="eyebrow">${page.eyebrow}</p>
      <h1>${page.title}</h1>
      <p class="page-intro">${page.intro}</p>
    </section>
    <section class="empty-state card" aria-labelledby="empty-title">
      <div class="empty-illustration" aria-hidden="true">${page.icon}</div>
      <h2 id="empty-title">${page.message}</h2>
      <p class="empty-detail">${page.detail}</p>
      ${route === 'settings' ? '<p id="gemini-result" class="muted" role="status" aria-live="polite">Ready to send a small test prompt.</p>' : ''}
      ${action}
    </section>
  `
}
