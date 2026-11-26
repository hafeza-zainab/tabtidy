const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Sequential, pausable tour runner. Each step may run UI actions and then hold its caption. */
export function createTourRunner(steps, { onStep = () => {}, onElapsed = () => {}, onFinish = () => {}, now = () => Date.now() } = {}) {
  let stopped = false
  let paused = false
  let skipRequested = false
  let pauseWaiters = []
  let skipWaiter
  let runPromise
  const startedAt = now()
  let pausedMs = 0
  let pauseAt = 0

  const waitWhilePaused = async () => {
    if (!paused) return
    await new Promise((resolve) => pauseWaiters.push(resolve))
  }
  const tick = async (duration) => {
    let remaining = duration
    while (!stopped && !skipRequested && remaining > 0) {
      await waitWhilePaused()
      onElapsed(Math.max(0, now() - startedAt - pausedMs))
      const before = now()
      await Promise.race([sleep(Math.min(100, remaining)), new Promise((resolve) => { skipWaiter = resolve })])
      skipWaiter = null
      const after = now()
      remaining -= paused ? Math.max(0, pauseAt - before) : Math.max(0, after - before)
    }
  }

  return {
    start() {
      if (runPromise) return runPromise
      runPromise = (async () => {
        try {
          for (let index = 0; index < steps.length && !stopped; index += 1) {
            skipRequested = false
            const step = steps[index]
            onStep(step, index, steps.length)
            try {
              await step.run?.()
              await tick(step.durationMs ?? 1000)
            } catch (error) {
              if (error?.name !== 'AbortError') console.warn(`Demo tour step ${index + 1} skipped:`, error)
            }
          }
        } finally {
          onFinish({ stopped, elapsedMs: Math.max(0, now() - startedAt - pausedMs) })
        }
      })()
      return runPromise
    },
    pause() {
      if (paused || stopped) return
      paused = true
      pauseAt = now()
    },
    resume() {
      if (!paused || stopped) return
      pausedMs += now() - pauseAt
      paused = false
      pauseWaiters.splice(0).forEach((resolve) => resolve())
    },
    skipStep() {
      skipRequested = true
      if (paused) this.resume()
      skipWaiter?.()
    },
    stop() {
      stopped = true
      paused = false
      pauseWaiters.splice(0).forEach((resolve) => resolve())
      skipWaiter?.()
    },
    get paused() { return paused },
    get stopped() { return stopped },
  }
}
