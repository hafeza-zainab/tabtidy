export function displayName(value, locale = 'en') {
  return String(value ?? '')
    .trim()
    .toLocaleLowerCase(locale)
    .replace(/(^|[\s'’\-])([\p{L}])/gu, (_match, boundary, letter) => `${boundary}${letter.toLocaleUpperCase(locale)}`)
}
