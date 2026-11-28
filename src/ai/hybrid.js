import { ai, ensureAppCheckToken } from '../firebase.js'
import { getGenerativeModel, InferenceMode } from 'firebase/ai'
import { getAIErrorStatus, toAIErrorMessage } from './errors.js'
import { requireAppCheckForMode } from './appCheckGate.js'
import { getSettings } from '../ledger/store.js'
import { recordAIRequest, recordCloudAvoided } from './sessionLog.js'
import { routeForPrivacy } from './privateRouting.js'
import { AI_CLOUD_MODELS } from './modelConfig.js'
import { callCloudWithResilience } from './cloudResilience.js'

export { toAIErrorMessage } from './errors.js'

export const INFERENCE_MODES = Object.freeze({
  PREFER_ON_DEVICE: InferenceMode.PREFER_ON_DEVICE,
  ONLY_ON_DEVICE: InferenceMode.ONLY_ON_DEVICE,
  PREFER_IN_CLOUD: InferenceMode.PREFER_IN_CLOUD,
  ONLY_IN_CLOUD: InferenceMode.ONLY_IN_CLOUD,
})

export const AI_CLOUD_MODEL = AI_CLOUD_MODELS.primary

const modelCache = new Map()
const deviceInitializations = new WeakMap()
const statusListeners = new Set()
let aiStatus = { state: 'cloud-only', progress: null }

const modeNames = Object.fromEntries(
  Object.entries(INFERENCE_MODES).map(([name, value]) => [name, value]),
)

function resolveMode(mode) {
  const value = modeNames[mode] ?? mode
  if (!Object.values(INFERENCE_MODES).includes(value)) {
    throw new TypeError(`Unsupported inference mode: ${mode}`)
  }
  return value
}

function setAIStatus(nextStatus) {
  aiStatus = nextStatus
  for (const listener of statusListeners) listener({ ...aiStatus })
}

export function getAIStatus() {
  return { ...aiStatus }
}

export function onAIStatusChange(listener) {
  statusListeners.add(listener)
  listener(getAIStatus())
  return () => statusListeners.delete(listener)
}

function modelKey(mode, schema, cloudModel) {
  let schemaKey = ''
  if (schema !== undefined) {
    try { schemaKey = JSON.stringify(schema) } catch { schemaKey = String(schema) }
  }
  return `${mode}:${schemaKey}:${cloudModel}`
}

export function createModel(mode = InferenceMode.PREFER_ON_DEVICE, schema, cloudModel = AI_CLOUD_MODELS.primary) {
  const resolvedMode = resolveMode(mode)
  const key = modelKey(resolvedMode, schema, cloudModel)
  if (modelCache.has(key)) return modelCache.get(key)

  const options = {
    mode: resolvedMode,
    inCloudParams: { model: cloudModel },
    onDeviceParams: {
      createOptions: {
        expectedInputs: [{ type: 'text', languages: ['en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
      },
    },
  }

  if (schema !== undefined) {
    options.inCloudParams.generationConfig = {
      responseMimeType: 'application/json',
      responseSchema: schema,
    }
    options.onDeviceParams.promptOptions = { responseConstraint: schema }
  }

  const model = getGenerativeModel(ai, options)
  modelCache.set(key, model)
  return model
}

function startDeviceInitialization(model, onProgress) {
  const existing = deviceInitializations.get(model)
  if (existing) return existing

  if (typeof model.initializeDeviceModel !== 'function') {
    return Promise.reject(new Error('This Firebase SDK does not support on-device model initialization.'))
  }

  setAIStatus({ state: 'downloading', progress: 0 })
  const initialization = model.initializeDeviceModel((progress) => {
    const normalized = Math.max(0, Math.min(1, Number(progress) || 0))
    setAIStatus({ state: 'downloading', progress: normalized })
    onProgress?.(normalized)
  }).then(() => {
    setAIStatus({ state: 'on-device-ready', progress: 1 })
  }).catch((error) => {
    setAIStatus({ state: 'cloud-only', progress: null })
    throw error
  })

  deviceInitializations.set(model, initialization)
  return initialization
}

/** Call from a user gesture such as the developer page's download button. */
export function initDeviceModel(options = {}) {
  const { schema, onProgress } = typeof options === 'function' ? { onProgress: options } : options
  const model = createModel(InferenceMode.ONLY_ON_DEVICE, schema)
  return startDeviceInitialization(model, onProgress)
}

function wrapAIError(error) {
  return Object.assign(new Error(toAIErrorMessage(error)), {
    cause: error,
    code: error?.code ?? 'ai/request-failed',
    status: getAIErrorStatus(error),
  })
}

function responseSource(response, mode) {
  if (response.inferenceSource === 'ON_DEVICE' || response.inferenceSource === 'on_device') return 'on-device'
  if (response.inferenceSource === 'IN_CLOUD' || response.inferenceSource === 'in_cloud') return 'cloud'
  if (mode === InferenceMode.ONLY_ON_DEVICE) return 'on-device'
  if (mode === InferenceMode.ONLY_IN_CLOUD) return 'cloud'
  throw new Error('Firebase AI Logic did not report whether this response used the device or cloud model.')
}

export async function runPrompt({ prompt, mode = InferenceMode.PREFER_ON_DEVICE, schema, onProgress, onRetry } = {}) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw new TypeError('A non-empty prompt is required.')
  const requestedMode = resolveMode(mode)
  const privateMode = getSettings().privateMode === true
  const routing = routeForPrivacy({
    requestedMode,
    privateMode,
    onlyOnDevice: InferenceMode.ONLY_ON_DEVICE,
    onlyInCloud: InferenceMode.ONLY_IN_CLOUD,
    preferInCloud: InferenceMode.PREFER_IN_CLOUD,
  })
  if (routing.blocked) {
    recordCloudAvoided('Private mode blocked a cloud request.')
    throw Object.assign(new Error('Private mode is on. Cloud AI is disabled. Turn off Private mode to use the cloud.'), { code: 'ai/private-mode-blocked' })
  }
  let resolvedMode = routing.mode
  const startedAt = performance.now()
  let cloudAttemptsLogged = false

  try {
    resolvedMode = await requireAppCheckForMode(resolvedMode, {
      onlyOnDevice: InferenceMode.ONLY_ON_DEVICE,
      preferOnDevice: InferenceMode.PREFER_ON_DEVICE,
      ensureToken: ensureAppCheckToken,
    })
    if (resolvedMode === InferenceMode.ONLY_IN_CLOUD) {
      cloudAttemptsLogged = true
      const cloudResponse = await callCloudWithResilience({
        primaryModel: AI_CLOUD_MODELS.primary,
        backupModel: AI_CLOUD_MODELS.backup,
        callModel: (cloudModel) => createModel(resolvedMode, schema, cloudModel).generateContent(prompt),
        onRetry,
        onAttempt: ({ path, model, outcome, detail, ms }) => recordAIRequest({
          path,
          requestedMode: String(requestedMode),
          ms,
          outcome,
          detail: [model, detail].filter(Boolean).join(': '),
        }),
      })
      const source = responseSource(cloudResponse.result.response, resolvedMode)
      return {
        text: cloudResponse.result.response.text(),
        source,
        ms: Math.round(performance.now() - startedAt),
      }
    }

    const model = createModel(resolvedMode, schema)
    if (resolvedMode !== InferenceMode.ONLY_IN_CLOUD) {
      const initialization = startDeviceInitialization(model, onProgress)
      if (resolvedMode === InferenceMode.ONLY_ON_DEVICE) await initialization
      else initialization.catch(() => {})
    }

    const result = await model.generateContent(prompt)
    const source = responseSource(result.response, resolvedMode)
    if (source === 'on-device') setAIStatus({ state: 'on-device-ready', progress: 1 })
    recordAIRequest({ path: source, requestedMode: String(requestedMode), ms: performance.now() - startedAt })
    return {
      text: result.response.text(),
      source,
      ms: Math.round(performance.now() - startedAt),
    }
  } catch (error) {
    if (error?.code !== 'ai/private-mode-blocked' && !cloudAttemptsLogged) {
      const path = resolvedMode === InferenceMode.ONLY_ON_DEVICE ? 'on-device' : resolvedMode === InferenceMode.ONLY_IN_CLOUD ? 'cloud' : 'unknown'
      recordAIRequest({ path, requestedMode: String(requestedMode), ms: performance.now() - startedAt, outcome: 'error', detail: error?.code ?? 'Request failed' })
    }
    throw wrapAIError(error)
  }
}
