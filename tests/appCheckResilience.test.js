import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { requireAppCheckForMode } from '../src/ai/appCheckGate.js'
import { toAIErrorMessage } from '../src/ai/errors.js'

const modes = { onlyDevice: 'only-device', preferDevice: 'prefer-device', onlyCloud: 'only-cloud', preferCloud: 'prefer-cloud' }

test('App Check failure leaves only-device inference available and blocks cloud-capable modes clearly', async () => {
  let checks = 0
  const ensureToken = async () => { checks += 1; throw new Error('provider unavailable') }
  assert.equal(await requireAppCheckForMode(modes.onlyDevice, {
    onlyOnDevice: modes.onlyDevice, preferOnDevice: modes.preferDevice, ensureToken,
  }), modes.onlyDevice)
  assert.equal(checks, 0)

  assert.equal(await requireAppCheckForMode(modes.preferDevice, {
    onlyOnDevice: modes.onlyDevice, preferOnDevice: modes.preferDevice, ensureToken,
  }), modes.onlyDevice)
  await assert.rejects(requireAppCheckForMode(modes.onlyCloud, {
    onlyOnDevice: modes.onlyDevice, preferOnDevice: modes.preferDevice, ensureToken,
  }), { code: 'app-check/unavailable' })
  await assert.rejects(requireAppCheckForMode(modes.preferCloud, {
    onlyOnDevice: modes.onlyDevice, preferOnDevice: modes.preferDevice, ensureToken,
  }), { code: 'app-check/unavailable' })
  assert.match(toAIErrorMessage({ code: 'app-check/unavailable' }), /Local records and other views remain available/)
})

test('Firebase App Check setup catches initialization failures and enables debug only in development', async () => {
  const source = await readFile(new URL('../src/firebase.js', import.meta.url), 'utf8')
  assert.match(source, /if \(isDev\) self\.FIREBASE_APPCHECK_DEBUG_TOKEN = true/)
  assert.match(source, /new ReCaptchaEnterpriseProvider\(isDev \? \(siteKey \|\| 'local-dev'\) : siteKey\)/)
  assert.doesNotMatch(source, /ReCaptchaV3Provider/)
  assert.match(source, /try \{[\s\S]*initializeAppCheck[\s\S]*\} catch \{/)
  assert.doesNotMatch(source, /if\s*\(\s*!isDev\s*\)\s*throw/)
})
