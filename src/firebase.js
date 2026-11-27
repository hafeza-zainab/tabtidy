import { initializeApp } from 'firebase/app'
import {
  getToken,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
} from 'firebase/app-check'
import { getAI, GoogleAIBackend } from 'firebase/ai'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
}

export const app = initializeApp(firebaseConfig)

const isDev = import.meta.env.DEV
const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY

if (isDev) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true
let appCheck = null
let appCheckFailure = false

function markAppCheckFailed() {
  appCheckFailure = true
  console.warn('Firebase App Check is unavailable. Local features remain available; cloud AI needs working App Check.')
}

try {
  if (!isDev && !siteKey) throw new Error('Production site key is missing.')

  // Registered provider is reCAPTCHA Enterprise. To switch a v3-registered app, replace this with:
  // const provider = new ReCaptchaV3Provider(isDev ? (siteKey || 'local-dev') : siteKey)
  const provider = new ReCaptchaEnterpriseProvider(isDev ? (siteKey || 'local-dev') : siteKey)
  appCheck = initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true })

  if (isDev) {
    getToken(appCheck).then(() => { appCheckFailure = false }).catch(markAppCheckFailed)
  }
} catch {
  markAppCheckFailed()
}

export { appCheck }

/** Require a real App Check token before any Firebase AI Logic cloud request. */
export async function ensureAppCheckToken() {
  if (!appCheck) {
    throw Object.assign(new Error('App Check could not be initialized.'), { code: 'app-check/unavailable' })
  }
  try {
    await getToken(appCheck)
    appCheckFailure = false
  } catch {
    appCheckFailure = true
    throw Object.assign(new Error('App Check could not obtain a token.'), { code: 'app-check/token-failed' })
  }
}

export function hasAppCheckFailure() { return appCheckFailure }

export const ai = getAI(app, { backend: new GoogleAIBackend() })
