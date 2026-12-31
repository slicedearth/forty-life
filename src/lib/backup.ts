import {
  parseSavedPod,
  parseSavedState,
  POD_STORAGE_VERSION,
  STORAGE_VERSION,
  serializeSavedPod,
  serializeSavedState,
  type SavedPod,
  type SavedState,
} from './storage'

export const BACKUP_VERSION = 1
export const MAX_BACKUP_BYTES = 256 * 1024
export type BackupResult = { status: 'exported'; json: string; filename: string } | { status: 'invalid' }
function exportBackup(kind: 'game' | 'pod', serialized: string | null, pod?: string | null): BackupResult {
  if (serialized === null || pod === null) return { status: 'invalid' }
  try {
    const json = JSON.stringify(
      {
        format: 'forty-life-backup',
        version: BACKUP_VERSION,
        kind,
        data: JSON.parse(serialized),
        ...(pod === undefined ? {} : { pod: JSON.parse(pod) }),
      },
      null,
      2
    )
    if (json.length > MAX_BACKUP_BYTES || new TextEncoder().encode(json).byteLength > MAX_BACKUP_BYTES) {
      return { status: 'invalid' }
    }
    return { status: 'exported', json, filename: `forty-life-${kind}-backup.json` }
  } catch {
    return { status: 'invalid' }
  }
}

/** Export is deliberately independent of browser storage, including when persistence is unavailable. */
export function exportGameBackup(
  state: SavedState,
  setup: SavedPod | null = state.originalPod ?? null
): BackupResult {
  const { originalPod: _original, ...snapshot } = state
  const pod = setup === null ? undefined : serializeSavedPod(setup)
  return exportBackup('game', serializeSavedState(snapshot), pod)
}
export function exportPodBackup(pod: SavedPod): BackupResult {
  return exportBackup('pod', serializeSavedPod(pod))
}

export type ReviewedBackup =
  { kind: 'game'; state: SavedState; pod?: SavedPod } | { kind: 'pod'; pod: SavedPod }

// Storage can salvage missing artwork. Imported files must match their validated
// representation exactly, including array lengths and nested commander links.
function matches(raw: unknown, canonical: unknown): boolean {
  if (raw === canonical) return true
  if (
    !raw ||
    !canonical ||
    typeof raw !== 'object' ||
    typeof canonical !== 'object' ||
    Array.isArray(raw) !== Array.isArray(canonical)
  )
    return false
  return (
    Object.keys(raw).length === Object.keys(canonical).length &&
    Object.entries(canonical).every(
      ([key, value]) => Object.hasOwn(raw, key) && matches(Reflect.get(raw, key), value)
    )
  )
}

function version(value: unknown) {
  return value && typeof value === 'object' && 'version' in value ? value.version : null
}

export function validatedPod(raw: unknown) {
  const v = version(raw)
  if (v !== 2 && v !== POD_STORAGE_VERSION) return null
  const pod = parseSavedPod(JSON.stringify(raw))
  return pod && matches(raw, { version: v, ...pod }) ? pod : null
}

export function parseBackup(json: string): ReviewedBackup | null {
  if (json.length > MAX_BACKUP_BYTES || new TextEncoder().encode(json).length > MAX_BACKUP_BYTES) return null
  try {
    const file = JSON.parse(json)
    if (file?.format !== 'forty-life-backup' || file.version !== BACKUP_VERSION) return null
    if (file.kind === 'pod') {
      const pod = validatedPod(file.data)
      return pod ? { kind: 'pod', pod } : null
    }
    const v = version(file.data)
    if (file.kind !== 'game' || (v !== 2 && v !== STORAGE_VERSION)) return null
    const state = parseSavedState(JSON.stringify(file.data))
    if (!state || state.originalPod || !matches(file.data, { version: v, ...state })) return null
    if (file.pod === undefined) return { kind: 'game', state }
    const pod = validatedPod(file.pod)
    return pod && pod.startingLife === state.startingLife && pod.players.length === state.players.length
      ? { kind: 'game', state, pod }
      : null
  } catch {
    return null
  }
}
