export function getAIErrorStatus(error) {
  const candidates = [
    error?.status,
    error?.httpStatus,
    error?.customData?.httpStatus,
    error?.response?.status,
    error?.cause?.status,
    error?.cause?.response?.status,
  ]
  for (const value of candidates) {
    const status = Number(value)
    if (Number.isInteger(status)) return status
  }
  const match = `${error?.code ?? ''} ${error?.message ?? ''}`.match(/\b(401|403|429|500|503)\b/)
  return match ? Number(match[1]) : null
}

export function toAIErrorMessage(error) {
  const message = String(error?.message ?? error ?? '')
  const code = String(error?.code ?? '')
  const status = getAIErrorStatus(error)

  if (code === 'ai/cloud-busy') {
    return 'The cloud model is busy right now. Your data is safe and everything else still works. Try again in a few minutes, or use Private mode.'
  }
  if (/app[-\s]*check|attestation|debug token/i.test(`${code} ${message}`)) {
    return 'App Check rejected or could not provide a valid token. Cloud AI needs a valid token; check this web app’s App Check provider and registration, then reload and try again. Local records and other views remain available.'
  }
  if (status === 401) {
    return 'Firebase AI Logic returned 401 (unauthorized). Check the Firebase web app configuration and Gemini Developer API setup.'
  }
  if (status === 403) {
    return 'Firebase AI Logic returned 403 (forbidden). Check App Check registration and enforcement, and confirm Firebase AI Logic is enabled for this project.'
  }
  if (status === 429 || /quota|resource.exhausted/i.test(`${code} ${message}`)) {
    return 'The Gemini quota is currently exhausted. Wait and try again, or check the project quota in Firebase Console.'
  }
  if (/offline|network|fetch failed|failed to fetch|internet/i.test(`${code} ${message}`)) {
    return 'The request could not reach Firebase. Check your internet connection and try again.'
  }
  if (/language.?model|prompt api|on.device|not.supported|download/i.test(`${code} ${message}`)) {
    return 'The on-device model is not ready in this Chrome session. Use desktop Chrome 139 or newer, enable the Prompt API flag, and prepare the model in Settings.'
  }
  if (/api.*(not enabled|has not been used)|service.disabled/i.test(`${code} ${message}`)) {
    return 'Firebase AI Logic is not enabled for this project yet. Finish its setup in Firebase Console and try again.'
  }
  return 'The AI request failed. Check the browser Console for the underlying Firebase error, then try again.'
}
