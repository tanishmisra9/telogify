// The export menu's last choices (format and aspect), remembered in localStorage so someone exporting many cards sets
// them once. Anything unreadable falls back to the defaults, which reproduce the original export (PNG, card shape).

export type ExportFormat = 'png' | 'jpeg'
export type ExportAspect = 'card' | '16x9'
export interface ExportPrefs {
  format: ExportFormat
  aspect: ExportAspect
}

export const DEFAULT_PREFS: ExportPrefs = { format: 'png', aspect: 'card' }
const KEY = 'telogify.export'

export function loadExportPrefs(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): ExportPrefs {
  try {
    const raw = JSON.parse(storage?.getItem(KEY) ?? 'null')
    return {
      format: raw?.format === 'jpeg' ? 'jpeg' : 'png',
      aspect: raw?.aspect === '16x9' ? '16x9' : 'card',
    }
  } catch {
    return DEFAULT_PREFS
  }
}

export function saveExportPrefs(prefs: ExportPrefs, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(KEY, JSON.stringify(prefs))
  } catch {
    // private mode / quota: the choice just isn't remembered
  }
}
