import { getAIErrorStatus } from './errors.js'

export const CLOUD_RETRY_DELAYS_MS = Object.freeze([2000, 5000])
export const CLOUD_BUSY_MESSAGE = 'The cloud model is busy right now. Your data is safe and everything else still works. Try again in a few minutes, or use Private mode.'

export function isCloudBusyError(error) {
  const status = getAIErrorStatus(error)
  return status === 500 || status === 503 || /high demand|overload|temporarily unavailable/i.test(`${error?.code ?? ''} ${error?.message ?? ''}`)
}

const defaultWait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Retries the same approved prompt on the primary model, then makes one backup attempt. */
export async function callCloudWithResilience({
  primaryModel,
  backupModel,
  callModel,
  onRetry,
  onAttempt,
  wait = defaultWait,
  now = () => performance.now(),
}) {
  const attempt = async (model, path) => {
    const startedAt = now()
    try {
      const result = await callModel(model)
      onAttempt?.({ model, path, outcome: 'success', ms: now() - startedAt })
      return { result, model, path }
    } catch (error) {
      onAttempt?.({ model, path, outcome: 'error', detail: error?.code ?? error?.message ?? 'Request failed', ms: now() - startedAt })
      throw error
    }
  }

  let lastError
  for (let index = 0; index <= CLOUD_RETRY_DELAYS_MS.length; index += 1) {
    if (index > 0) {
      const delay = CLOUD_RETRY_DELAYS_MS[index - 1]
      onRetry?.()
      await wait(delay)
    }
    try {
      return await attempt(primaryModel, index === 0 ? 'cloud' : 'cloud-retry')
    } catch (error) {
      lastError = error
      if (!isCloudBusyError(error)) throw error
    }
  }

  try {
    return await attempt(backupModel, 'cloud-backup')
  } catch (error) {
    if (!isCloudBusyError(error)) throw error
    const busyError = Object.assign(new Error(CLOUD_BUSY_MESSAGE), {
      code: 'ai/cloud-busy',
      status: getAIErrorStatus(error) ?? getAIErrorStatus(lastError),
      cause: error,
    })
    throw busyError
  }
}
