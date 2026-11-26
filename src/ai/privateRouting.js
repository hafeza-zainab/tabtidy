export function routeForPrivacy({ requestedMode, privateMode, onlyOnDevice, onlyInCloud, preferInCloud }) {
  if (!privateMode) return { mode: requestedMode, blocked: false }
  if (requestedMode === onlyInCloud || requestedMode === preferInCloud) {
    return { mode: onlyOnDevice, blocked: true }
  }
  return { mode: onlyOnDevice, blocked: false }
}
