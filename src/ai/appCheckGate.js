/** Gate cloud-capable inference on App Check; preserve an on-device-only path if check is unavailable. */
export async function requireAppCheckForMode(mode, {
  onlyOnDevice,
  preferOnDevice,
  ensureToken,
}) {
  if (mode === onlyOnDevice) return mode
  try {
    await ensureToken()
    return mode
  } catch {
    if (mode === preferOnDevice) return onlyOnDevice
    throw Object.assign(new Error('Firebase App Check is unavailable. Cloud AI needs a valid App Check token; local records and other views still work.'), {
      code: 'app-check/unavailable',
    })
  }
}
