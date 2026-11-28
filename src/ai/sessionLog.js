const requests = []
const listeners = new Set()

function notify() {
  for (const listener of listeners) listener(getSessionLog())
}

export function recordAIRequest({ path, requestedMode, ms = 0, outcome = 'success', detail = '' }) {
  requests.push({
    at: new Date().toISOString(),
    path,
    requestedMode,
    ms: Math.max(0, Math.round(Number(ms) || 0)),
    outcome,
    detail,
  })
  if (requests.length > 1000) requests.shift()
  notify()
}

export function recordCloudAvoided(reason = 'Cloud request was not sent') {
  recordAIRequest({ path: 'cloud-avoided', requestedMode: 'ONLY_IN_CLOUD', outcome: 'avoided', detail: reason })
}

export function getSessionLog() {
  const countPath = (path) => requests.filter((request) => request.path === path)
  const average = (items) => items.length
    ? Math.round(items.reduce((sum, request) => sum + request.ms, 0) / items.length)
    : null
  const onDevice = countPath('on-device')
  const cloud = requests.filter((request) => ['cloud', 'cloud-retry', 'cloud-backup'].includes(request.path))
  return {
    onDeviceCount: onDevice.length,
    cloudCount: cloud.length,
    onDeviceAverageMs: average(onDevice),
    cloudAverageMs: average(cloud),
    cloudAvoidedCount: countPath('cloud-avoided').length,
    requests: requests.slice(-10).reverse().map((request) => ({ ...request })),
  }
}

export function onSessionLogChange(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function clearSessionLog() {
  requests.length = 0
  notify()
}
