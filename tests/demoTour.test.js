import test from 'node:test'
import assert from 'node:assert/strict'
import { access, readFile, readdir } from 'node:fs/promises'
import { beginDemoBackup, recoverInterruptedDemo, DEMO_BACKUP_KEY, DEMO_IN_PROGRESS_KEY } from '../src/demo/tourStorage.js'
import { createTourRunner, estimateNarrationMs } from '../src/demo/tourRunner.js'
import { narration } from '../src/demo/narration.js'
import { formatTourStepTitle } from '../src/demo/tour.js'
import { createSampleSession } from '../src/demo/sampleSession.js'
import { getSessionLog } from '../src/ai/sessionLog.js'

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

test('narration IDs are unique and cover each tour step a to j exactly once', () => {
  assert.equal(new Set(narration.map((block) => block.id)).size, narration.length)
  const covered = narration.flatMap((block) => block.covers)
  assert.deepEqual(covered.slice().sort(), [...'abcdefghij'])
  assert.ok(narration.every((block) => block.audio.startsWith('/demo-audio/step-') && block.caption.length > 0))
  for (const block of narration) {
    assert.ok(Array.isArray(block.cues) && block.cues.length > 0)
    assert.ok(block.cues.every((cue) => Number.isFinite(cue.at) && cue.at >= 0 && cue.at <= 1 && typeof cue.action === 'string'))
    assert.ok(block.covers.every((step) => block.cues.some((cue) => cue.action === step)))
    assert.deepEqual(block.cues.map((cue) => cue.at), block.cues.map((cue) => cue.at).slice().sort((a, b) => a - b))
  }
})

test('every narration URL maps to a tracked MP3 asset in the public audio directory', async () => {
  const audioDirectory = new URL('../public/demo-audio/', import.meta.url)
  const files = await readdir(audioDirectory)
  assert.deepEqual(
    files.filter((name) => /^step-\d{2}\.mp3$/.test(name)).sort(),
    Array.from({ length: 9 }, (_, index) => `step-${String(index + 1).padStart(2, '0')}.mp3`),
  )
  for (const block of narration) {
    const filename = block.audio.replace(/^\/demo-audio\//, '')
    assert.ok(files.includes(filename), `${block.audio} should exist`)
    await access(new URL(filename, audioDirectory))
  }
})

class MockAudio {
  static instances = []
  static failFiles = new Set()
  static duration = 2

  constructor(src) {
    this.src = src
    this.duration = MockAudio.duration
    this.volume = 1
    this.muted = false
    this.paused = true
    this.listeners = new Map()
    MockAudio.instances.push(this)
  }
  addEventListener(type, listener, options = {}) {
    const listeners = this.listeners.get(type) ?? []
    listeners.push({ listener, once: options.once })
    this.listeners.set(type, listeners)
  }
  emit(type) {
    const listeners = this.listeners.get(type) ?? []
    this.listeners.set(type, listeners.filter((entry) => !entry.once))
    for (const entry of listeners) entry.listener(new Event(type))
  }
  load() {
    queueMicrotask(() => this.emit(MockAudio.failFiles.has(this.src) ? 'error' : 'loadedmetadata'))
  }
  play() { this.paused = false; this.playCount = (this.playCount ?? 0) + 1; return Promise.resolve() }
  pause() { this.paused = true }
  end() { this.paused = true; this.emit('ended') }
}

async function until(condition, timeoutMs = 500) {
  const deadline = Date.now() + timeoutMs
  while (!condition() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 1))
  assert.ok(condition(), 'condition did not become true before timeout')
}

test('runner waits for narration end after actions finish and preloads the next same-origin file', async () => {
  MockAudio.instances = []
  const started = []
  const steps = [{ id: 'a', run: () => {} }, { id: 'b', run: () => {} }]
  const blocks = [
    { id: 'audio-a', audio: '/demo-audio/mock-a.mp3', caption: 'A caption long enough.', covers: ['a'] },
    { id: 'audio-b', audio: '/demo-audio/mock-b.mp3', caption: 'Another caption.', covers: ['b'] },
  ]
  const runner = createTourRunner(steps, blocks, { audioFactory: (src) => new MockAudio(src), onBlock: (block) => started.push(block.id) })
  const done = runner.start()
  await until(() => MockAudio.instances.length >= 2 && started.length === 1)
  assert.deepEqual(started, ['audio-a'])
  await until(() => MockAudio.instances[0].playCount === 1)
  assert.equal(MockAudio.instances[0].playCount, 1)
  assert.equal(MockAudio.instances[1].src, '/demo-audio/mock-b.mp3')
  MockAudio.instances[0].end()
  await until(() => started.length === 2)
  runner.stop()
  await done
})

test('missing narration warns once and completes with a caption reading-time fallback', async () => {
  MockAudio.instances = []
  MockAudio.failFiles = new Set(['/demo-audio/missing-test.mp3'])
  const warnings = []
  const originalWarn = console.warn
  console.warn = (...args) => warnings.push(args)
  try {
    const runner = createTourRunner([{ id: 'a', run: () => {} }], [
      { id: 'missing', audio: '/demo-audio/missing-test.mp3', caption: 'fallback caption', covers: ['a'] },
    ], { audioFactory: (src) => new MockAudio(src), fallbackMs: () => 20 })
    await runner.start()
  } finally {
    console.warn = originalWarn
    MockAudio.failFiles = new Set()
  }
  assert.equal(warnings.length, 1)
  assert.equal(estimateNarrationMs(''), 4000)
  assert.equal(estimateNarrationMs('12345678901234567890'), 4000)
})

test('pause/resume, skip, stop, mute, and volume control mocked audio', async () => {
  MockAudio.instances = []
  const steps = [
    { id: 'a', run: async ({ wait }) => wait(80) },
    { id: 'b', run: async ({ wait }) => wait(80) },
    { id: 'c', run: async ({ wait }) => wait(80) },
  ]
  const blocks = ['a', 'b', 'c'].map((id) => ({ id: `block-${id}`, audio: `/demo-audio/control-${id}.mp3`, caption: id, covers: [id] }))
  let runner
  runner = createTourRunner(steps, blocks, { audioFactory: (src) => new MockAudio(src) })
  const done = runner.start()
  try {
    await until(() => MockAudio.instances.length >= 2 && MockAudio.instances[0].playCount)
    runner.pause()
    assert.equal(runner.paused, true)
    assert.equal(MockAudio.instances[0].paused, true)
    runner.setMuted(true)
    runner.setVolume(0.35)
    assert.equal(MockAudio.instances[0].muted, true)
    assert.equal(MockAudio.instances[0].volume, 0.35)
    runner.resume()
    assert.equal(runner.paused, false)
    assert.ok(MockAudio.instances[0].playCount >= 2)
    runner.skipStep()
    await until(() => MockAudio.instances.some((audio) => audio.src.endsWith('control-b.mp3') && audio.playCount))
    MockAudio.instances.find((audio) => audio.src.endsWith('control-b.mp3')).end()
    await until(() => MockAudio.instances.some((audio) => audio.src.endsWith('control-c.mp3') && audio.playCount))
  } finally {
    runner.stop()
    await done
  }
  assert.equal(runner.stopped, true)
  assert.ok(MockAudio.instances.every((audio) => audio.paused))
})

test('recording headings omit narration counters while normal tour headings retain them', () => {
  const step = { id: 'd', title: 'You decide what leaves' }
  assert.equal(formatTourStepTitle(step, 3, true), 'D · You decide what leaves')
  assert.equal(formatTourStepTitle(step, 3), 'D · You decide what leaves · narration 4 of 9')
})

test('tour runner keeps a privacy preview action pending until narration ends', async () => {
  MockAudio.instances = []
  let previewVisible = false
  let cancelled = false
  const runner = createTourRunner([
    { id: 'd', run: async ({ waitForNarration }) => {
      previewVisible = true
      await waitForNarration()
      cancelled = true
      previewVisible = false
    } },
  ], [{ id: 'privacy', audio: '/demo-audio/privacy.mp3', caption: 'privacy caption', covers: ['d'] }], {
    audioFactory: (src) => new MockAudio(src),
  })
  const done = runner.start()
  await until(() => MockAudio.instances[0]?.playCount && previewVisible)
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(previewVisible, true)
  assert.equal(cancelled, false)
  MockAudio.instances[0].end()
  await done
  assert.equal(cancelled, true)
  assert.equal(previewVisible, false)
})

test('tour runner starts each cue at its audio-duration fraction', async () => {
  MockAudio.instances = []
  MockAudio.duration = 0.12
  const cues = []
  const runner = createTourRunner([
    { id: 'a', run: async ({ waitForCue }) => { cues.push(['a', Date.now()]); await waitForCue('middle'); cues.push(['middle', Date.now()]) } },
    { id: 'b', run: async () => { cues.push(['b', Date.now()]) } },
  ], [{ id: 'timed', audio: '/demo-audio/timed.mp3', caption: 'timed caption', covers: ['a', 'b'], cues: [
    { at: 0, action: 'a' }, { at: 0.5, action: 'middle' }, { at: 0.75, action: 'b' },
  ] }], { audioFactory: (src) => new MockAudio(src) })
  const done = runner.start()
  await until(() => cues.some(([name]) => name === 'b'))
  MockAudio.instances[0].end()
  await done
  const timeOf = (name) => cues.find(([cue]) => cue === name)[1]
  assert.ok(timeOf('middle') - timeOf('a') >= 40)
  assert.ok(timeOf('b') - timeOf('a') >= 65)
  MockAudio.duration = 2
})

test('missing audio scales cue points to the caption timer fallback', async () => {
  MockAudio.instances = []
  MockAudio.failFiles = new Set(['/demo-audio/fallback-cues.mp3'])
  const cues = []
  const originalWarn = console.warn
  console.warn = () => {}
  try {
    const runner = createTourRunner([
      { id: 'a', run: async ({ waitForCue }) => { cues.push(['a', Date.now()]); await waitForCue('late'); cues.push(['late', Date.now()]) } },
    ], [{ id: 'fallback-cues', audio: '/demo-audio/fallback-cues.mp3', caption: 'fallback', covers: ['a'], cues: [
      { at: 0, action: 'a' }, { at: 0.6, action: 'late' },
    ] }], { audioFactory: (src) => new MockAudio(src), fallbackMs: () => 100 })
    await runner.start()
  } finally {
    console.warn = originalWarn
    MockAudio.failFiles = new Set()
  }
  assert.ok(cues.find(([name]) => name === 'late')[1] - cues.find(([name]) => name === 'a')[1] >= 45)
})

test('sample How this ran rows are illustrative and never mutate the real session log', () => {
  const before = getSessionLog()
  const sample = createSampleSession(1_800_000_000_000)
  assert.equal(sample.onDeviceCount, 1)
  assert.equal(sample.cloudCount, 0)
  assert.equal(sample.cloudAvoidedCount, 2)
  assert.match(sample.requests.find((request) => request.path === 'cloud-preview').outcome, /declined/)
  assert.deepEqual(getSessionLog(), before)
})

test('tour wiring contains no AI model or external-fetch calls', async () => {
  const source = await readFile(new URL('../src/demo/tour.js', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /\b(fetch|runPrompt|generateContent|speechSynthesis)\b/)
  assert.match(source, /sample-result/)
  assert.match(source, /await waitForCue\('show-preview'\)[\s\S]*?await waitForCue\('focus-name'\)[\s\S]*?await waitForCue\('focus-number'\)[\s\S]*?await waitForCue\('cancel-preview'\)/)
  assert.match(source, /bar\.classList\.add\('recording-active'\)/)
  assert.match(source, /finalHoldMs: recording \? 2000 : 0/)
  assert.doesNotMatch(source, /click\('export-(?:json|csv)'\)/)
  assert.match(source, /Demo export preview ready\. No file was downloaded\./)
  assert.match(source, /typeAcrossDuration\('note-input'/)
  assert.match(source, /id: 'b'[\s\S]*?click\('sample-result'\)/)
  assert.match(source, /\.cloud-preview mark/)
  assert.match(source, /focusPreviewPlaceholder\(placeholders\[0\]\)[\s\S]*?focusPreviewPlaceholder\(placeholders\[1\]\)/)
  assert.match(source, /tabtidy:sample-session/)
  const styles = await readFile(new URL('../src/styles/app.css', import.meta.url), 'utf8')
  assert.match(styles, /\.demo-tour-bar\.recording-mode\.recording-active \.demo-tour-controls \{ display: none; \}/)
  const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8')
  assert.match(main, /demoSampleSessionActive \? createSampleSession\(\) : getSessionLog\(\)/)
})
