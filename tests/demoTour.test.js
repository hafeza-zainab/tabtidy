import test from 'node:test'
import assert from 'node:assert/strict'
import { beginDemoBackup, recoverInterruptedDemo, DEMO_BACKUP_KEY, DEMO_IN_PROGRESS_KEY } from '../src/demo/tourStorage.js'
import { createTourRunner } from '../src/demo/tourRunner.js'

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  }
}

test('interrupted demo recovery restores the exact prior app data and clears its backup marker', () => {
  const storage = memoryStorage({ 'tabtidy.data': '{"entries":[{"id":"original"}],"settings":{"privateMode":true}}' })
  const original = storage.getItem('tabtidy.data')
  beginDemoBackup(storage)
  storage.setItem('tabtidy.data', '{"entries":[{"id":"demo-sample"}]}')
  assert.equal(storage.getItem(DEMO_IN_PROGRESS_KEY), '1')
  assert.ok(storage.getItem(DEMO_BACKUP_KEY))

  assert.equal(recoverInterruptedDemo(storage), true)
  assert.equal(storage.getItem('tabtidy.data'), original)
  assert.equal(storage.getItem(DEMO_IN_PROGRESS_KEY), null)
  assert.equal(storage.getItem(DEMO_BACKUP_KEY), null)
  assert.equal(recoverInterruptedDemo(storage), false)
})

test('interrupted demo recovery returns to a genuinely empty store', () => {
  const storage = memoryStorage()
  beginDemoBackup(storage)
  storage.setItem('tabtidy.data', '{"entries":["demo"]}')
  recoverInterruptedDemo(storage)
  assert.equal(storage.getItem('tabtidy.data'), null)
})

test('tour runner continues after a missing step target and supports skipping', async () => {
  const stepsSeen = []
  const executed = []
  const warnings = []
  const originalWarn = console.warn
  console.warn = (...args) => warnings.push(args)
  let runner
  runner = createTourRunner([
    { title: 'missing target', durationMs: 1000, run: () => { throw new Error('target missing') } },
    { title: 'skip this', durationMs: 5000 },
    { title: 'final', durationMs: 0, run: () => executed.push('final') },
  ], { onStep: (step) => { stepsSeen.push(step.title); if (step.title === 'skip this') runner.skipStep() } })
  try { await runner.start() } finally { console.warn = originalWarn }
  assert.deepEqual(stepsSeen, ['missing target', 'skip this', 'final'])
  assert.deepEqual(executed, ['final'])
  assert.equal(warnings.length, 1)
})

test('tour runner pauses its dwell time and stops cleanly', async () => {
  const visited = []
  const runner = createTourRunner([{ title: 'pause', durationMs: 100, run: () => visited.push('ran') }, { title: 'after', durationMs: 0, run: () => visited.push('after') }])
  const finished = runner.start()
  runner.pause()
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(runner.paused, true)
  runner.resume()
  await finished
  assert.deepEqual(visited, ['ran', 'after'])
})
