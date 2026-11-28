import test from 'node:test'
import assert from 'node:assert/strict'
import { clearSessionLog, getSessionLog, recordAIRequest, recordCloudAvoided } from '../src/ai/sessionLog.js'

test('session log counts paths, averages latency, and keeps only the latest ten requests', () => {
  clearSessionLog()
  recordAIRequest({ path: 'on-device', requestedMode: 'ONLY_ON_DEVICE', ms: 100 })
  recordAIRequest({ path: 'cloud', requestedMode: 'ONLY_IN_CLOUD', ms: 300 })
  recordAIRequest({ path: 'cloud-retry', requestedMode: 'ONLY_IN_CLOUD', ms: 500 })
  recordAIRequest({ path: 'cloud-backup', requestedMode: 'ONLY_IN_CLOUD', ms: 700 })
  recordCloudAvoided('Private mode blocked a request')
  for (let index = 0; index < 11; index += 1) {
    recordAIRequest({ path: 'on-device', requestedMode: 'ONLY_ON_DEVICE', ms: 200 })
  }

  const summary = getSessionLog()
  assert.equal(summary.onDeviceCount, 12)
  assert.equal(summary.cloudCount, 3)
  assert.equal(summary.onDeviceAverageMs, 192)
  assert.equal(summary.cloudAverageMs, 500)
  assert.equal(summary.cloudAvoidedCount, 1)
  assert.equal(summary.requests.length, 10)
  assert.ok(summary.requests.every((request) => !('prompt' in request)))
  clearSessionLog()
})
