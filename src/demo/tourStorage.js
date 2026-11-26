export const DEMO_BACKUP_KEY = 'tabtidy.demo.backup'
export const DEMO_IN_PROGRESS_KEY = 'tabtidy.demo.in-progress'
const APP_DATA_KEY = 'tabtidy.data'

/** Save the complete raw app record before a demo modifies the local store. */
export function beginDemoBackup(storage = globalThis.localStorage) {
  const backup = JSON.stringify({
    hadData: storage.getItem(APP_DATA_KEY) !== null,
    data: storage.getItem(APP_DATA_KEY),
  })
  storage.setItem(DEMO_BACKUP_KEY, backup)
  storage.setItem(DEMO_IN_PROGRESS_KEY, '1')
}

/** Restore the exact pre-demo record and clear the recovery marker. */
export function restoreDemoBackup(storage = globalThis.localStorage) {
  if (storage.getItem(DEMO_IN_PROGRESS_KEY) !== '1') return false
  const raw = storage.getItem(DEMO_BACKUP_KEY)
  if (raw) {
    const backup = JSON.parse(raw)
    if (backup.hadData) storage.setItem(APP_DATA_KEY, backup.data)
    else storage.removeItem(APP_DATA_KEY)
  }
  storage.removeItem(DEMO_BACKUP_KEY)
  storage.removeItem(DEMO_IN_PROGRESS_KEY)
  return true
}

/** Called before app rendering, so a tab closed mid-tour cannot strand demo data. */
export function recoverInterruptedDemo(storage = globalThis.localStorage) {
  return restoreDemoBackup(storage)
}
