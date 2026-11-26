import { initializeApp } from 'firebase/app'
import {
  getToken,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
} from 'firebase/app-check'
import { getAI, GoogleAIBackend, getGenerativeModel } from 'firebase/ai'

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
const siteKey =
  import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY || (isDev ? 'local-dev' : '')

if (isDev) {
  self.FIREBASE_APPCHECK_DEBUG_TOKEN = true
}

export let appCheck

if (siteKey) {
  appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(siteKey),
    isTokenAutoRefreshEnabled: true,
  })

  if (isDev) {
    getToken(appCheck).catch((error) => {
      console.warn('Unable to request the App Check debug token:', error)
    })
  }
}

const ai = getAI(app, { backend: new GoogleAIBackend() })

export const geminiModel = getGenerativeModel(ai, {
  model: 'gemini-3.8-flash',
})
