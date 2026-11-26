const DEFAULT_LOCALE = 'en-US'

function currencyDigits(currency) {
  return new Intl.NumberFormat('en', { style: 'currency', currency })
    .resolvedOptions().maximumFractionDigits
}

function localeSeparators(locale) {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6)
  return {
    group: parts.find((part) => part.type === 'group')?.value ?? ',',
    decimal: parts.find((part) => part.type === 'decimal')?.value ?? '.',
  }
}

function parseDecimalString(value, locale) {
  const { group, decimal } = localeSeparators(locale)
  const input = String(value).trim().replace(/[\u00a0\u202f]/g, group === ' ' ? ' ' : group)
  if (!input || !/^[+-]?[\d\s.,]+$/.test(input)) return null

  const sign = /^[+-]/.test(input) ? input[0] : ''
  const unsigned = sign ? input.slice(1) : input
  if (!unsigned || !/\d/.test(unsigned)) return null

  const decimalParts = unsigned.split(decimal)
  if (decimalParts.length > 2) return null
  const [integerPart, fractionPart] = decimalParts
  if (!integerPart || (decimalParts.length === 2 && (!fractionPart || !/^\d+$/.test(fractionPart)))) return null

  const groups = integerPart.split(group)
  if (groups.some((part) => !/^\d+$/.test(part))) return null
  if (groups.length > 1 && (groups[0].length > 3 || groups[0].length < 1 || groups.slice(1).some((part) => part.length !== 3))) return null

  const whole = groups.join('')
  return `${sign}${whole}${decimalParts.length === 2 ? `.${fractionPart}` : ''}`
}

/** Parses a locale-formatted amount. Returns null when its separators are invalid or ambiguous. */
export function parseAmountString(amountString, locale = DEFAULT_LOCALE) {
  const normalized = parseDecimalString(amountString, locale)
  if (normalized === null) return null
  const amount = Number(normalized)
  return Number.isFinite(amount) ? amount : null
}

/** Converts a localized major-unit amount into integer minor units without floating point rounding. */
export function toMinor(amountString, currency, locale = DEFAULT_LOCALE) {
  const normalized = parseDecimalString(amountString, locale)
  if (normalized === null) return null

  const digits = currencyDigits(currency)
  const match = normalized.match(/^([+-]?)(\d+)(?:\.(\d+))?$/)
  if (!match) return null
  const [, sign, whole, fraction = ''] = match
  if (fraction.length > digits) return null

  const scale = 10n ** BigInt(digits)
  const minor = BigInt(whole) * scale + BigInt((fraction + '0'.repeat(digits)).slice(0, digits) || '0')
  const signedMinor = sign === '-' ? -minor : minor
  const result = Number(signedMinor)
  return Number.isSafeInteger(result) ? result : null
}

export function formatMoney(minor, currency, locale = DEFAULT_LOCALE) {
  if (!Number.isSafeInteger(minor)) throw new TypeError('Money must be an integer number of minor units.')
  const digits = currencyDigits(currency)
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(minor / (10 ** digits))
}
