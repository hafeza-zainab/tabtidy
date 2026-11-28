/** Static illustrative data for the guided tour; never writes to the real AI session log. */
export function createSampleSession(now = Date.now()) {
  const stamp = (offsetMs) => new Date(now - offsetMs).toISOString()
  return {
    onDeviceCount: 1,
    cloudCount: 0,
    onDeviceAverageMs: 842,
    cloudAverageMs: null,
    cloudAvoidedCount: 2,
    requests: [
      { path: 'cloud-preview', at: stamp(1000), outcome: 'sample · declined · nothing sent', ms: 0 },
      { path: 'cloud-avoided', at: stamp(3000), outcome: 'sample · avoided', ms: 0 },
      { path: 'on-device', at: stamp(6000), outcome: 'sample · completed', ms: 842 },
    ],
  }
}
