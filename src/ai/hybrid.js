import { ai } from '../firebase.js'
import { getGenerativeModel, InferenceMode } from 'firebase/ai'

export const INFERENCE_MODES = Object.freeze({
  PREFER_ON_DEVICE: InferenceMode.PREFER_ON_DEVICE,
  ONLY_ON_DEVICE: InferenceMode.ONLY_ON_DEVICE,
  PREFER_IN_CLOUD: InferenceMode.PREFER_IN_CLOUD,
  ONLY_IN_CLOUD: InferenceMode.ONLY_IN_CLOUD,
})

export const AI_CLOUD_MODEL = 'gemini-3.8-flash'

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

function modelKey(mode, schema) {
  let schemaKey = ''
  if (schema !== undefined) {
    try { schemaKey = JSON.stringify(schema) } catch { schemaKey = String(schema) }
  }
  return `${mode}:${schemaKey}`
}

export function createModel(mode = InferenceMode.PREFER_ON_DEVICE, schema) {
  const resolvedMode = resolveMode(mode)
  const key = modelKey(resolvedMode, schema)
  if (modelCache.has(key)) return modelCache.get(key)

  const options = {
    mode: resolvedMode,
    inCloudParams: { model: AI_CLOUD_MODEL },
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
export function initDeviceModel(onProgress) {
  const model = createModel(InferenceMode.PREFER_ON_DEVICE)
  return startDeviceInitialization(model, onProgress)
}

function getStatusCode(error) {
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
  const match = `${error?.code ?? ''} ${error?.message ?? ''}`.match(/\b(401|403|429)\b/)
  return match ? Number(match[1]) : null
}

export function toAIErrorMessage(error) {
  const message = String(error?.message ?? error ?? '')
  const code = String(error?.code ?? '')
  const status = getStatusCode(error)

  if (/app\s*check|appcheck|attestation|debug token/i.test(`${code} ${message}`)) {
    return 'App Check rejected the request. Check that this Chrome debug token is registered for this Firebase web app, then reload and try again.'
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
    return 'The on-device model is not ready in this Chrome session. Use Chrome 139 or newer, enable the Prompt API flag, and start the model download from the developer page.'
  }
  if (/api.*(not enabled|has not been used)|service.disabled/i.test(`${code} ${message}`)) {
    return 'Firebase AI Logic is not enabled for this project yet. Finish its setup in Firebase Console and try again.'
  }
  return 'The AI request failed. Check the browser Console for the underlying Firebase error, then try again.'
}

function wrapAIError(error) {
  return Object.assign(new Error(toAIErrorMessage(error)), {
    cause: error,
    code: error?.code ?? 'ai/request-failed',
    status: getStatusCode(error),
  })
}

function responseSource(response, mode) {
  if (response.inferenceSource === 'ON_DEVICE' || response.inferenceSource === 'on_device') return 'on-device'
  if (response.inferenceSource === 'IN_CLOUD' || response.inferenceSource === 'in_cloud') return 'cloud'
  if (mode === InferenceMode.ONLY_ON_DEVICE) return 'on-device'
  if (mode === InferenceMode.ONLY_IN_CLOUD) return 'cloud'
  throw new Error('Firebase AI Logic did not report whether this response used the device or cloud model.')
}

export async function runPrompt({ prompt, mode = InferenceMode.PREFER_ON_DEVICE, schema, onProgress } = {}) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw new TypeError('A non-empty prompt is required.')
  const resolvedMode = resolveMode(mode)
  const model = createModel(resolvedMode, schema)
  const startedAt = performance.now()

  try {
    if (resolvedMode !== InferenceMode.ONLY_IN_CLOUD) {
      const initialization = startDeviceInitialization(model, onProgress)
      if (resolvedMode === InferenceMode.ONLY_ON_DEVICE) await initialization
      else initialization.catch(() => {})
    }

    const result = await model.generateContent(prompt)
    const source = responseSource(result.response, resolvedMode)
    if (source === 'on-device') setAIStatus({ state: 'on-device-ready', progress: 1 })
    return {
      text: result.response.text(),
      source,
      ms: Math.round(performance.now() - startedAt),
    }
  } catch (error) {
    throw wrapAIError(error)
  }
}
