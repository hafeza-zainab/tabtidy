const missingWarnings = new Set()

export function estimateNarrationMs(caption) {
  return Math.max(4000, (String(caption ?? '').length / 14) * 1000)
}

function abortError() {
  const error = new Error('The current narration block was skipped or stopped.')
  error.name = 'AbortError'
  return error
}

function createPausableTimer(durationMs, onDone) {
  let remaining = durationMs
  let timer
  let startedAt
  let settled = false
  const finish = () => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    onDone()
  }
  const start = () => {
    if (settled || timer) return
    startedAt = Date.now()
    timer = setTimeout(finish, Math.max(0, remaining))
  }
  return {
    start,
    pause() {
      if (!timer || settled) return
      clearTimeout(timer)
      timer = null
      remaining = Math.max(0, remaining - (Date.now() - startedAt))
    },
    resume: start,
    stop: finish,
  }
}

/** Runs steps grouped by narration block and waits for both actions and audio/fallback. */
export function createTourRunner(steps, blocks, {
  audioFactory = (src) => new Audio(src),
  fallbackMs = estimateNarrationMs,
  muted = false,
  volume = 1,
  devMode = false,
  onBlock = () => {},
  onStep = () => {},
  onElapsed = () => {},
  onMuteChange = () => {},
  onSkip = () => {},
  onStop = () => {},
  onFinish = () => {},
  finalHoldMs = 0,
  now = () => Date.now(),
} = {}) {
  let stopped = false
  let paused = false
  let skipRequested = false
  let currentPlayback
  let runPromise
  let ticker
  let activeBlockIndex = -1
  const startedAt = now()
  let pausedMs = 0
  let pauseAt = 0
  const pendingDelays = new Set()
  const durations = new Map()
  const groups = blocks.map((block) => ({ ...block, steps: steps.filter((step) => block.covers.includes(step.id)) }))

  const wait = (durationMs) => new Promise((resolve, reject) => {
    if (stopped || skipRequested) { reject(abortError()); return }
    let remaining = Math.max(0, durationMs)
    let timer = null
    let markedAt = 0
    let settled = false
    const cleanup = () => { clearTimeout(timer); pendingDelays.delete(delay) }
    const finish = () => { if (settled) return; settled = true; cleanup(); resolve() }
    const cancel = () => { if (settled) return; settled = true; cleanup(); reject(abortError()) }
    const start = () => {
      if (settled || paused || timer) return
      markedAt = now()
      timer = setTimeout(finish, remaining)
    }
    const delay = {
      pause() {
        if (!timer || settled) return
        clearTimeout(timer)
        timer = null
        remaining = Math.max(0, remaining - (now() - markedAt))
      },
      resume: start,
      cancel,
    }
    pendingDelays.add(delay)
    start()
  })

  const logDuration = (block, durationMs) => {
    if (!Number.isFinite(durationMs) || durations.has(block.id)) return
    durations.set(block.id, durationMs)
    if (devMode) console.info(`[demo narration] ${block.audio.split('/').at(-1)}: ${(durationMs / 1000).toFixed(1)}s`)
  }

  const preparePlayback = (block) => {
    let audio
    let failed = false
    let active = false
    let fallbackTimer
    let finishMedia
    let setDuration
    let durationKnown = false
    let mediaResolved = false
    const durationReady = new Promise((resolve) => { setDuration = resolve })
    const mediaDone = new Promise((resolve) => { finishMedia = resolve })
    const estimatedMs = fallbackMs(block.caption)

    const finish = () => {
      if (mediaResolved) return
      mediaResolved = true
      fallbackTimer?.stop()
      finishMedia()
    }
    const startFallback = (reason) => {
      if (mediaResolved) return
      failed = true
      if (fallbackTimer) {
        if (active && !paused) fallbackTimer.start()
        return
      }
      if (!missingWarnings.has(block.audio)) {
        missingWarnings.add(block.audio)
        console.warn(`[demo narration] Audio unavailable (${block.audio}); showing the caption and using its reading-time fallback.`)
      }
      if (!durationKnown) {
        durationKnown = true
        setDuration(estimatedMs)
        logDuration(block, estimatedMs)
      }
      fallbackTimer = createPausableTimer(estimatedMs, finish)
      if (active && !paused) fallbackTimer.start()
      void reason
    }

    try {
      audio = audioFactory(block.audio)
      audio.preload = 'auto'
      audio.muted = muted
      audio.volume = Math.max(0, Math.min(1, volume))
      audio.addEventListener('loadedmetadata', () => {
        if (durationKnown) return
        const ms = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration * 1000 : estimatedMs
        durationKnown = true
        setDuration(ms)
        logDuration(block, ms)
      }, { once: true })
      audio.addEventListener('ended', () => {
        if (!durationKnown) {
          durationKnown = true
          setDuration(estimatedMs)
          logDuration(block, estimatedMs)
        }
        finish()
      }, { once: true })
      audio.addEventListener('error', () => { if (active) startFallback('load error'); else failed = true }, { once: true })
      audio.src = block.audio
      audio.load?.()
    } catch (error) {
      failed = true
      startFallback(error)
    }

    const playback = {
      durationReady,
      done: mediaDone,
      start() {
        active = true
        if (failed) { startFallback('preload error'); return }
        const playActual = () => {
          if (failed || mediaResolved || paused) return
          audio.muted = muted
          try {
            const result = audio.play()
            result?.catch?.((error) => startFallback(error))
          } catch (error) { startFallback(error) }
        }
        durationReady.then(() => {
          if (primingPromise) primingPromise.then(playActual)
          else playActual()
        })
      },
      pause() { audio?.pause?.(); fallbackTimer?.pause() },
      resume() {
        if (failed) { fallbackTimer?.resume(); return }
        try {
          const result = audio?.play?.()
          result?.catch?.((error) => startFallback(error))
        } catch (error) { startFallback(error) }
      },
      stop() {
        audio?.pause?.()
        try { if (audio) audio.currentTime = 0 } catch { /* no-op for not-yet-loaded media */ }
        if (!durationKnown) {
          durationKnown = true
          setDuration(estimatedMs)
          logDuration(block, estimatedMs)
        }
        fallbackTimer?.stop()
        finish()
      },
      setMuted(value) { if (audio) audio.muted = value },
      setVolume(value) { if (audio) audio.volume = Math.max(0, Math.min(1, value)) },
    }
    let primingPromise
    playback.prime = () => {
      if (!audio || failed || primingPromise) return primingPromise ?? Promise.resolve()
      audio.muted = true
      try {
        primingPromise = Promise.resolve(audio.play()).then(() => {
          audio.pause?.()
          try { audio.currentTime = 0 } catch { /* media may not be seekable yet */ }
          audio.muted = muted
        }).catch(() => { audio.pause?.() })
      } catch { audio.pause?.(); primingPromise = Promise.resolve() }
      return primingPromise
    }
    return playback
  }

  const ensurePrepared = (index) => {
    const block = groups[index]
    if (!block) return null
    if (!block.playback) block.playback = preparePlayback(block)
    return block.playback
  }

  const abortActionDelays = () => { for (const delay of [...pendingDelays]) delay.cancel() }

  const completeActions = async (group, groupIndex, playback, blockStartedElapsed) => {
    const durationMs = await playback.durationReady
    const cueFractions = new Map((group.cues ?? []).map(({ action, at }) => [action, Math.max(0, Math.min(1, Number(at) || 0))]))
    if (!group.cues?.length) group.steps.forEach((step, index) => cueFractions.set(step.id, index / Math.max(1, group.steps.length)))
    const waitForCue = async (action) => {
      if (!cueFractions.has(action)) throw new Error(`Missing narration cue for ${action}`)
      const cueElapsedMs = durationMs * cueFractions.get(action)
      const elapsedMs = now() - startedAt - pausedMs - (paused ? now() - pauseAt : 0) - blockStartedElapsed
      if (cueElapsedMs > elapsedMs) await wait(cueElapsedMs - elapsedMs)
    }
    for (let stepIndex = 0; stepIndex < group.steps.length; stepIndex += 1) {
      if (stopped || skipRequested) throw abortError()
      const step = group.steps[stepIndex]
      await waitForCue(step.id)
      onStep(step, stepIndex, group.steps.length, groupIndex)
      try { await step.run?.({ wait, waitForNarration: () => playback.done, waitForCue, durationMs }) }
      catch (error) {
        if (error?.name === 'AbortError') throw error
        console.warn(`Demo tour step ${step.id} skipped:`, error)
      }
    }
  }

  const finishRecording = async () => {
    if (finalHoldMs > 0 && !stopped) {
      try { await wait(finalHoldMs) } catch { /* Stop cancels the final hold. */ }
    }
  }

  return {
    start() {
      if (runPromise) return runPromise
      runPromise = (async () => {
        ticker = setInterval(() => onElapsed(Math.max(0, now() - startedAt - pausedMs)), 250)
        try {
          for (let index = 0; index < groups.length && !stopped; index += 1) {
            activeBlockIndex = index
            skipRequested = false
            const group = groups[index]
            currentPlayback = ensurePrepared(index)
            const blockStartedElapsed = now() - startedAt - pausedMs - (paused ? now() - pauseAt : 0)
            onBlock(group, index, groups.length)
            currentPlayback?.start()
            ensurePrepared(index + 1) // preload the following same-origin audio while this block plays
            try {
              await Promise.all([completeActions(group, index, currentPlayback, blockStartedElapsed), currentPlayback.done])
            } catch (error) {
              currentPlayback?.stop()
              if (error?.name !== 'AbortError') console.warn(`Demo narration block ${group.id} skipped:`, error)
            }
          }
          await finishRecording()
        } finally {
          clearInterval(ticker)
          currentPlayback?.stop()
          if (devMode) {
            let totalMs = 0
            for (const block of groups) {
              const durationMs = durations.get(block.id) ?? fallbackMs(block.caption)
              totalMs += durationMs
              if (!durations.has(block.id)) console.info(`[demo narration] ${block.audio.split('/').at(-1)}: ${durationMs / 1000}s estimated`)
            }
            console.info(`[demo narration] total: ${(totalMs / 1000).toFixed(1)}s`)
          }
          onFinish({ stopped, elapsedMs: Math.max(0, now() - startedAt - pausedMs) })
        }
      })()
      return runPromise
    },
    prime() { return ensurePrepared(0)?.prime() ?? Promise.resolve() },
    pause() {
      if (paused || stopped) return
      paused = true
      pauseAt = now()
      currentPlayback?.pause()
      pendingDelays.forEach((delay) => delay.pause())
    },
    resume() {
      if (!paused || stopped) return
      pausedMs += now() - pauseAt
      paused = false
      currentPlayback?.resume()
      pendingDelays.forEach((delay) => delay.resume())
    },
    skipStep() {
      if (stopped) return
      skipRequested = true
      currentPlayback?.stop()
      abortActionDelays()
      onSkip(groups[activeBlockIndex])
    },
    stop() {
      if (stopped) return
      stopped = true
      currentPlayback?.stop()
      abortActionDelays()
      onStop()
    },
    setMuted(value) {
      muted = Boolean(value)
      currentPlayback?.setMuted(muted)
      groups.forEach((group, index) => { if (index > activeBlockIndex) group.playback?.setMuted(muted) })
      onMuteChange(muted)
    },
    setVolume(value) {
      volume = Math.max(0, Math.min(1, Number(value)))
      currentPlayback?.setVolume(volume)
      groups.forEach((group, index) => { if (index > activeBlockIndex) group.playback?.setVolume(volume) })
    },
    wait,
    get muted() { return muted },
    get paused() { return paused },
    get stopped() { return stopped },
  }
}
