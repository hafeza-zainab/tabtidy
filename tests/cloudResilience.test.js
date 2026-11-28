import test from 'node:test'
import assert from 'node:assert/strict'
import { callCloudWithResilience, CLOUD_BUSY_MESSAGE } from '../src/ai/cloudResilience.js'
import { toAIErrorMessage } from '../src/ai/errors.js'

const busyError = (status = 503, message = 'High demand') => Object.assign(new Error(message), { status })

test('retries the identical cloud request and succeeds on primary retry', async () => {
  const calls = []
  const attempts = []
  const delays = []
  let retryMessages = 0
  let count = 0
  const prompt = 'approved redacted prompt'
  const response = await callCloudWithResilience({
    primaryModel: 'primary', backupModel: 'backup',
    callModel: async (model) => {
      calls.push({ model, prompt })
      count += 1
      if (count === 1) throw busyError(500)
      return 'ok'
    },
    onAttempt: (attempt) => attempts.push(attempt),
    onRetry: () => { retryMessages += 1 },
    wait: async (ms) => delays.push(ms),
    now: (() => { let time = 0; return () => ++time })(),
  })

  assert.equal(response.result, 'ok')
  assert.deepEqual(calls, [{ model: 'primary', prompt }, { model: 'primary', prompt }])
  assert.deepEqual(delays, [2000])
  assert.equal(retryMessages, 1)
  assert.deepEqual(attempts.map(({ path, outcome }) => [path, outcome]), [['cloud', 'error'], ['cloud-retry', 'success']])
})

test('uses one backup model after two delayed retries fail', async () => {
  const calls = []
  const attempts = []
  const delays = []
  const prompt = 'approved redacted prompt'
  const response = await callCloudWithResilience({
    primaryModel: 'primary', backupModel: 'backup',
    callModel: async (model) => {
      calls.push({ model, prompt })
      if (model === 'primary') throw busyError()
      return 'backup ok'
    },
    onAttempt: (attempt) => attempts.push(attempt),
    wait: async (ms) => delays.push(ms),
  })

  assert.equal(response.result, 'backup ok')
  assert.deepEqual(calls.map(({ model }) => model), ['primary', 'primary', 'primary', 'backup'])
  assert.deepEqual(delays, [2000, 5000])
  assert.equal(attempts.at(-1).path, 'cloud-backup')
  assert.equal(attempts.length, 4)
})

test('reports the friendly busy message after all primary and backup attempts fail', async () => {
  const attempts = []
  await assert.rejects(callCloudWithResilience({
    primaryModel: 'primary', backupModel: 'backup',
    callModel: async () => { throw busyError(503) },
    onAttempt: (attempt) => attempts.push(attempt),
    wait: async () => {},
  }), (error) => {
    assert.equal(error.code, 'ai/cloud-busy')
    assert.equal(toAIErrorMessage(error), CLOUD_BUSY_MESSAGE)
    return true
  })
  assert.deepEqual(attempts.map(({ path, outcome }) => [path, outcome]), [
    ['cloud', 'error'], ['cloud-retry', 'error'], ['cloud-retry', 'error'], ['cloud-backup', 'error'],
  ])
})

test('does not retry or switch models for non-overload errors such as App Check rejection', async () => {
  const denied = Object.assign(new Error('App Check token invalid'), { code: 'app-check/invalid' })
  const calls = []
  await assert.rejects(callCloudWithResilience({
    primaryModel: 'primary', backupModel: 'backup',
    callModel: async (model) => { calls.push(model); throw denied },
    wait: async () => assert.fail('should not wait'),
  }), denied)
  assert.deepEqual(calls, ['primary'])
})
