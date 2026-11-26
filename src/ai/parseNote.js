import { toMinor } from '../ledger/money.js'
import { recordCloudAvoided } from './sessionLog.js'

export const TRANSACTION_SCHEMA = {
  type: 'object',
  nullable: false,
  properties: {
    transactions: {
      type: 'array',
      nullable: false,
      items: {
        type: 'object',
        nullable: false,
        properties: {
          type: { type: 'string', enum: ['sale', 'payment', 'expense', 'refund'] },
          customerName: { type: 'string', nullable: true },
          items: {
            type: 'array',
            nullable: false,
            items: {
              type: 'object',
              nullable: false,
              properties: {
                name: { type: 'string', nullable: false },
                quantity: { type: 'number', nullable: true },
                unit: { type: 'string', nullable: true },
                unitPrice: { type: 'number', nullable: true },
              },
              required: ['name', 'quantity', 'unit', 'unitPrice'],
            },
          },
          totalAmount: { type: 'number', nullable: true },
          currency: { type: 'string', nullable: true },
          amountPaid: { type: 'number', nullable: true },
          dueDate: { type: 'string', nullable: true },
          ambiguities: { type: 'array', items: { type: 'string' }, nullable: false },
        },
        required: ['type', 'customerName', 'items', 'totalAmount', 'currency', 'amountPaid', 'dueDate', 'ambiguities'],
      },
    },
  },
  required: ['transactions'],
}

const TRANSACTION_TYPES = new Set(['sale', 'payment', 'expense', 'refund'])
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export class ParseValidationError extends Error {
  constructor(reasons) {
    super(`The model response did not pass validation: ${reasons.join('; ')}`)
    this.name = 'ParseValidationError'
    this.reasons = reasons
  }
}

export class CloudApprovalRequiredError extends Error {
  constructor(preview, reasons) {
    super('Cloud inference needs your approval before the redacted request can be sent.')
    this.name = 'CloudApprovalRequiredError'
    this.preview = preview
    this.reasons = reasons
  }
}

function supportedCurrency(code) {
  if (typeof code !== 'string' || !/^[A-Z]{3}$/.test(code)) return false
  const supported = Intl.supportedValuesOf?.('currency')
  if (supported) return supported.includes(code)
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: code })
    return true
  } catch {
    return false
  }
}

function validDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function normalizeName(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase()
}

function matchesForCustomerName(name, customers) {
  const needle = normalizeName(name)
  if (!needle) return []
  return customers.filter((customer) => [customer.name, ...(customer.aliases ?? [])]
    .some((candidate) => normalizeName(candidate) === needle))
}

function restorePlaceholder(value, placeholderToName) {
  if (typeof value !== 'string') return { value, ambiguous: false }
  const key = normalizeName(value)
  for (const [placeholder, customerName] of Object.entries(placeholderToName)) {
    if (normalizeName(placeholder) !== key) continue
    return customerName
      ? { value: customerName, ambiguous: false }
      : { value: null, ambiguous: true }
  }
  return { value, ambiguous: false }
}

function parseModelResponse(responseText) {
  let value = responseText
  if (typeof responseText === 'string') {
    try { value = JSON.parse(responseText) } catch {
      throw new ParseValidationError(['response was not valid JSON'])
    }
  }
  const transactions = Array.isArray(value) ? value : value?.transactions
  if (!Array.isArray(transactions)) throw new ParseValidationError(['response must contain a transactions array'])
  return transactions.filter((transaction) => {
    if (!transaction || typeof transaction !== 'object' || Array.isArray(transaction)) return false
    if (Object.keys(transaction).length === 0) return false
    const items = Array.isArray(transaction.items) ? transaction.items : []
    const amount = transaction.totalAmount
    const missingOrZeroAmount = amount == null || amount === 0
    return !(missingOrZeroAmount && items.length === 0)
  })
}

function amountToMinor(amount, currency, field, reasons, { allowZero = false } = {}) {
  if (amount === null) return null
  if (typeof amount !== 'number' || !Number.isFinite(amount) || (allowZero ? amount < 0 : amount <= 0)) {
    reasons.push(`${field} must be ${allowZero ? 'a non-negative' : 'a positive'} number or null`)
    return null
  }
  const minor = toMinor(String(amount), currency, 'en-US')
  if (minor === null) reasons.push(`${field} cannot be represented in ${currency} minor units`)
  return minor
}

/** Validates model JSON, applies the default currency, converts money, and resolves customer matches. */
export function validateTransactions(responseText, {
  customers = [],
  defaultCurrency = 'USD',
  placeholderToName = {},
} = {}) {
  const rawTransactions = parseModelResponse(responseText)
  if (!rawTransactions.length) {
    throw new ParseValidationError(['No usable transactions remained after empty or amount-less entries were removed.'])
  }
  const reasons = []
  if (!supportedCurrency(defaultCurrency)) reasons.push('default currency must be a supported ISO 4217 code')

  const transactions = rawTransactions.map((transaction, index) => {
    const label = `transaction ${index + 1}`
    if (!transaction || typeof transaction !== 'object' || Array.isArray(transaction)) {
      reasons.push(`${label} must be an object`)
      return null
    }
    const transactionReasons = []
    if (!TRANSACTION_TYPES.has(transaction.type)) transactionReasons.push(`${label} has an unsupported type`)
    if (transaction.customerName !== null && typeof transaction.customerName !== 'string') {
      transactionReasons.push(`${label} customerName must be a string or null`)
    }
    if (!Array.isArray(transaction.items)) transactionReasons.push(`${label} items must be an array`)
    if (!Array.isArray(transaction.ambiguities) || transaction.ambiguities.some((value) => typeof value !== 'string')) {
      transactionReasons.push(`${label} ambiguities must be an array of strings`)
    }
    if (transaction.dueDate !== null && !validDate(transaction.dueDate)) {
      transactionReasons.push(`${label} dueDate must be a real YYYY-MM-DD date or null`)
    }

    const currencyWasDefaulted = transaction.currency === null
    const currency = currencyWasDefaulted ? defaultCurrency : transaction.currency
    if (currency !== null && !supportedCurrency(currency)) transactionReasons.push(`${label} currency must be a supported ISO 4217 code or null`)
    const effectiveCurrency = currency ?? defaultCurrency
    const amountMinor = amountToMinor(transaction.totalAmount, effectiveCurrency, `${label} totalAmount`, transactionReasons)
    const paidMinor = amountToMinor(transaction.amountPaid, effectiveCurrency, `${label} amountPaid`, transactionReasons, { allowZero: true })

    const items = Array.isArray(transaction.items) ? transaction.items.map((item, itemIndex) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        transactionReasons.push(`${label} item ${itemIndex + 1} must be an object`)
        return null
      }
      if (typeof item.name !== 'string' || !item.name.trim()) transactionReasons.push(`${label} item ${itemIndex + 1} needs a name`)
      if (item.quantity !== null && (typeof item.quantity !== 'number' || !Number.isFinite(item.quantity) || item.quantity <= 0)) {
        transactionReasons.push(`${label} item ${itemIndex + 1} quantity must be positive or null`)
      }
      if (item.unit !== null && typeof item.unit !== 'string') transactionReasons.push(`${label} item ${itemIndex + 1} unit must be a string or null`)
      const unitPriceMinor = amountToMinor(item.unitPrice, effectiveCurrency, `${label} item ${itemIndex + 1} unitPrice`, transactionReasons)
      return { ...item, name: String(item.name ?? '').trim(), unitPriceMinor }
    }).filter(Boolean) : []

    const rawAmbiguities = Array.isArray(transaction.ambiguities) ? transaction.ambiguities.filter((value) => typeof value === 'string') : []
    if (transaction.totalAmount === null && !rawAmbiguities.some((value) => /amount/i.test(value))) {
      rawAmbiguities.push('Total amount needs confirmation.')
    }
    if (transaction.amountPaid === null && !rawAmbiguities.some((value) => /paid|payment/i.test(value))) {
      rawAmbiguities.push('Amount paid needs confirmation.')
    }
    if (items.some((item) => item.unitPrice === null) && !rawAmbiguities.some((value) => /price/i.test(value))) {
      rawAmbiguities.push('One or more item prices need confirmation.')
    }

    const restored = restorePlaceholder(transaction.customerName, placeholderToName)
    let customerName = restored.value
    let customerId = null
    if (restored.ambiguous) {
      rawAmbiguities.push('The customer name was hidden because it matched more than one saved customer.')
      customerName = null
    } else if (customerName) {
      const matches = matchesForCustomerName(customerName, customers)
      if (matches.length === 1) customerId = matches[0].id
      if (matches.length > 1) rawAmbiguities.push(`More than one saved customer matches “${customerName}”; choose one before saving.`)
    }

    reasons.push(...transactionReasons)
    return {
      type: transaction.type,
      customerName,
      customerId,
      items,
      totalAmount: transaction.totalAmount,
      amountMinor,
      currency: effectiveCurrency,
      currencyWasDefaulted,
      amountPaid: transaction.amountPaid,
      paidMinor,
      dueDate: transaction.dueDate,
      ambiguities: [...new Set(rawAmbiguities)],
    }
  })

  if (reasons.length) throw new ParseValidationError(reasons)
  return transactions
}

function addDays(dateString, days) {
  const date = new Date(`${dateString}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function nextWeekday(today, weekday) {
  const current = new Date(`${today}T00:00:00.000Z`).getUTCDay()
  return addDays(today, (weekday - current + 7) % 7)
}

function promptFor({ note, today, defaultCurrency, customers, products, cloudLabels }) {
  const knownCustomers = cloudLabels ?? customers.map((customer) => customer.name)
  const knownProducts = products.map((product) => typeof product === 'string' ? product : product.name).filter(Boolean)
  const friday = nextWeekday(today, 5)
  const examples = [
    {
      note: 'Sold 3 candles to Customer A for $39; they will pay Friday.',
      output: {
        transactions: [{ type: 'sale', customerName: 'Customer A', items: [{ name: 'candles', quantity: 3, unit: 'each', unitPrice: 13 }], totalAmount: 39, currency: null, amountPaid: 0, dueDate: friday, ambiguities: [] }],
      },
    },
    {
      note: 'Sold 2 mugs to Customer B for $20; Customer B paid $8 now and will pay the rest Friday.',
      output: {
        transactions: [{ type: 'sale', customerName: 'Customer B', items: [{ name: 'mugs', quantity: 2, unit: 'each', unitPrice: 10 }], totalAmount: 20, currency: null, amountPaid: 8, dueDate: friday, ambiguities: [] }],
      },
    },
    {
      note: 'Bought packaging for $14.',
      output: {
        transactions: [{ type: 'expense', customerName: null, items: [{ name: 'packaging', quantity: 1, unit: 'purchase', unitPrice: 14 }], totalAmount: 14, currency: null, amountPaid: null, dueDate: null, ambiguities: [] }],
      },
    },
  ]
  return [
    'Extract all ledger transactions from the note. Return only JSON matching the provided schema.',
    'Most notes describe exactly one transaction. Create multiple transactions only when the note clearly describes multiple separate events.',
    'A promised future payment belongs in the sale transaction as dueDate; do not create a payment transaction for a promise. Create a payment transaction only when money was actually received.',
    'Never create a transaction with a missing or zero total amount. If the note does not provide an amount, omit that transaction unless it has specific line items that make a useful draft.',
    'Use only information in the note. Use null when a value is not stated; never guess amounts.',
    'If the note uses the $ symbol, set currency to null so the app can apply its default currency.',
    'Resolve relative dates using the supplied today date. Use YYYY-MM-DD for dueDate.',
    'Include an ambiguity when a detail is missing or unclear. Transactions may be sales, payments, expenses, or refunds.',
    `Examples (today is ${today}; resolve Friday as ${friday}): ${JSON.stringify(examples)}`,
    `Context: ${JSON.stringify({ today, defaultCurrency, knownCustomers, knownProducts, note })}`,
  ].join('\n')
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function alphabeticPlaceholder(index) {
  let value = index + 1
  let label = ''
  while (value > 0) {
    value -= 1
    label = String.fromCharCode(65 + (value % 26)) + label
    value = Math.floor(value / 26)
  }
  return `Customer ${label}`
}

/**
 * TODO(Phase 7): move this retry-only redaction into ai/redact.js and show the exact cloud preview.
 * Known names and aliases are replaced locally before the fallback request is made.
 */
export function prepareCloudRetry(note, customers) {
  const customerLabels = customers.map((_customer, index) => alphabeticPlaceholder(index))
  const nameToOwners = new Map()
  customers.forEach((customer, index) => {
    for (const value of [customer.name, ...(customer.aliases ?? [])]) {
      const key = normalizeName(value)
      if (!key) continue
      const owners = nameToOwners.get(key) ?? new Set()
      owners.add(index)
      nameToOwners.set(key, owners)
    }
  })

  const replacements = []
  for (const [name, owners] of nameToOwners) {
    const indexes = [...owners]
    replacements.push({
      name,
      label: indexes.length === 1 ? customerLabels[indexes[0]] : 'Ambiguous Customer',
      customerName: indexes.length === 1 ? customers[indexes[0]].name : null,
    })
  }
  replacements.sort((a, b) => b.name.length - a.name.length)

  let redactedNote = note
  const placeholderToName = {}
  const maskedValues = new Set()
  const replaceValue = (value, label, localName) => {
    const key = normalizeName(value)
    if (!key || maskedValues.has(key)) return
    const expression = new RegExp(`(^|[^\\p{L}\\p{N}_])(${escapeRegExp(value)})(?=$|[^\\p{L}\\p{N}_])`, 'giu')
    redactedNote = redactedNote.replace(expression, (_match, before) => `${before}${label}`)
    placeholderToName[label] = localName
    maskedValues.add(key)
  }

  for (const replacement of replacements) replaceValue(replacement.name, replacement.label, replacement.customerName)

  // Hide phone-like values and long numeric/account identifiers, keeping the original only in this local map.
  redactedNote = redactedNote.replace(/[\w.+-]+@[\w.-]+\.[A-Z]{2,}/gi, () => {
    const label = `Private detail ${Object.keys(placeholderToName).length + 1}`
    placeholderToName[label] = null
    return label
  })
  redactedNote = redactedNote.replace(/\b(?=[A-Z0-9-]{8,}\b)(?=[A-Z0-9-]*\d)[A-Z0-9-]+\b/gi, (value) => {
    const label = `Private detail ${Object.keys(placeholderToName).length + 1}`
    placeholderToName[label] = null
    return label
  })
  redactedNote = redactedNote.replace(/\+?\d(?:[\d().\s-]*\d){5,}/g, (value) => {
    const label = `Private detail ${Object.keys(placeholderToName).length + 1}`
    placeholderToName[label] = null
    return label
  })

  const commonCapitalizedWords = new Set([
    'a', 'an', 'and', 'are', 'bought', 'by', 'cash', 'customer', 'customers', 'expense',
    'expenses', 'friday', 'i', 'in', 'is', 'it', 'january', 'february', 'march', 'april',
    'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
    'monday', 'paid', 'payment', 'payments', 'received', 'refund', 'sale', 'sold', 'spent',
    'saturday', 'sunday', 'the', 'thursday', 'tuesday', 'wednesday', 'with',
  ])
  const capitalized = [...new Set(note.match(/\b[A-Z][\p{L}'’-]{1,}(?:\s+[A-Z][\p{L}'’-]{1,})*/gu) ?? [])]
    .sort((a, b) => b.length - a.length)
  let nextCustomerIndex = customers.length
  for (const value of capitalized) {
    if (commonCapitalizedWords.has(normalizeName(value))) continue
    const label = alphabeticPlaceholder(nextCustomerIndex++)
    replaceValue(value, label, value)
  }

  return {
    note: redactedNote,
    cloudLabels: customerLabels,
    placeholderToName,
  }
}

export async function parseNote(note, {
  today = new Date().toISOString().slice(0, 10),
  defaultCurrency = 'USD',
  locale = 'en-US',
  customers = [],
  products = [],
  runModel,
  onCloudPreview,
  privateMode = false,
} = {}) {
  if (typeof note !== 'string' || !note.trim()) throw new TypeError('Enter a note to parse.')
  if (typeof runModel !== 'function') throw new TypeError('A model runner must be provided to parseNote.')
  const callModel = runModel
  const redaction = prepareCloudRetry(note.trim(), customers)
  const safePrompt = promptFor({
    note: redaction.note,
    today,
    defaultCurrency,
    customers,
    products,
    cloudLabels: redaction.cloudLabels,
  })
  let first
  let firstFailure = null
  try {
    // ONLY_ON_DEVICE prevents a silent cloud fallback while the local model is unavailable.
    first = await callModel({ prompt: safePrompt, mode: 'ONLY_ON_DEVICE', schema: TRANSACTION_SCHEMA })
  } catch (error) {
    firstFailure = error
  }

  if (first) {
    try {
      const transactions = validateTransactions(first.text, {
        customers,
        defaultCurrency,
        locale,
        placeholderToName: redaction.placeholderToName,
      })
      recordCloudAvoided('On-device parse passed validation, so no cloud retry was needed.')
      return { transactions, source: first.source, ms: first.ms, escalated: false, reasons: [] }
    } catch (error) {
      if (!(error instanceof ParseValidationError)) throw error
      firstFailure = error
    }
  }

  const cloudPrompt = promptFor({
    note: redaction.note,
    today,
    defaultCurrency,
    customers,
    products,
    cloudLabels: redaction.cloudLabels,
  })
  if (privateMode) {
    recordCloudAvoided('Private mode prevented a cloud retry after the local parse needed review.')
    throw new Error('Private mode is on, so no cloud request was sent. Review the note or try again after the on-device model is ready.')
  }
  if (typeof onCloudPreview !== 'function') {
    recordCloudAvoided('No privacy preview was available, so the cloud retry was not sent.')
    throw new CloudApprovalRequiredError(cloudPrompt, firstFailure?.reasons ?? [firstFailure?.message ?? 'On-device model unavailable.'])
  }

  const approved = await onCloudPreview({
    text: cloudPrompt,
    reasons: firstFailure?.reasons ?? [firstFailure?.message ?? 'On-device model unavailable.'],
    placeholders: Object.keys(redaction.placeholderToName),
  })
  if (!approved) {
    recordCloudAvoided('Cloud request declined at the privacy preview.')
    return { transactions: [], source: 'none', ms: first?.ms ?? 0, escalated: false, cancelled: true, reasons: [] }
  }

  const second = await callModel({ prompt: cloudPrompt, mode: 'ONLY_IN_CLOUD', schema: TRANSACTION_SCHEMA })
  const transactions = validateTransactions(second.text, {
      customers,
      defaultCurrency,
      locale,
      placeholderToName: redaction.placeholderToName,
    })
  return {
    transactions,
    source: second.source,
    ms: (first?.ms ?? 0) + (second.ms ?? 0),
    escalated: true,
    reasons: firstFailure?.reasons ?? [firstFailure?.message ?? 'On-device model unavailable.'],
  }
}
