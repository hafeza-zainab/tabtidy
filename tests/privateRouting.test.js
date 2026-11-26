import test from 'node:test'
import assert from 'node:assert/strict'
import { routeForPrivacy } from '../src/ai/privateRouting.js'

const modes = { onlyOnDevice: 'ONLY_ON_DEVICE', onlyInCloud: 'ONLY_IN_CLOUD', preferInCloud: 'PREFER_IN_CLOUD' }

test('Private mode routes every allowed request to ONLY_ON_DEVICE and blocks cloud modes', () => {
  for (const requestedMode of ['PREFER_ON_DEVICE', modes.onlyOnDevice]) {
    assert.deepEqual(routeForPrivacy({ ...modes, requestedMode, privateMode: true }), { mode: modes.onlyOnDevice, blocked: false })
  }
  for (const requestedMode of [modes.onlyInCloud, modes.preferInCloud]) {
    assert.deepEqual(routeForPrivacy({ ...modes, requestedMode, privateMode: true }), { mode: modes.onlyOnDevice, blocked: true })
  }
})

test('turning Private mode off preserves the chosen inference mode', () => {
  assert.deepEqual(routeForPrivacy({ ...modes, requestedMode: modes.onlyInCloud, privateMode: false }), { mode: modes.onlyInCloud, blocked: false })
})
