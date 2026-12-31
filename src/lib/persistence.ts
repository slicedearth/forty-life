import { STORAGE_KEY, STORAGE_VERSION, isBoundedSavedRaw, isValidIdentity,
  parseSavedStateResult, serializeSavedState, type SavedState, type SavedStateReadResult,
  type StorageReader, type StorageWriter } from './storage'

type PersistenceStorage = StorageReader & StorageWriter
export interface PersistenceOptions { sessionId: string; storage?: PersistenceStorage }
export type PersistenceLoadResult = Omit<SavedStateReadResult, 'status'> & {
  status: SavedStateReadResult['status'] | 'conflict'
}
export interface PersistenceWriteResult {
  status: 'saved' | 'conflict' | 'invalid' | 'unavailable'
  revision: number
}
export interface PersistenceCheckResult { status: 'unchanged' | 'conflict' | 'unavailable'; revision: number }
export type PersistenceStatus = PersistenceLoadResult['status'] | PersistenceWriteResult['status']
export interface PersistenceEvent {
  key: string | null
  newValue: string | null
  storageArea?: Storage | null
}
export interface PersistenceManager {
  load(): PersistenceLoadResult
  check(): PersistenceCheckResult
  save(state: SavedState): PersistenceWriteResult
  restore(state: SavedState): PersistenceWriteResult
  clear(gameId: string): PersistenceWriteResult
  takeover(): PersistenceLoadResult
  handleStorageEvent(event: PersistenceEvent): { status: 'unchanged' | 'conflict' }
}

/** Raw comparisons detect stale tabs, but localStorage has no atomic cross-tab CAS. No merging or lease is implied. */
export function createPersistenceManager(options: PersistenceOptions): PersistenceManager {
  let initialized = false
  let expectedRaw: string | null = null
  let revision = 0
  let blocked = false
  let unknownAfterReadFailure = false
  let activeGameId: string | null = null
  const storage = () => options.storage ?? globalThis.localStorage
  const outcome = (status: PersistenceWriteResult['status']): PersistenceWriteResult => ({ status, revision })
  const conflictLoad = (): PersistenceLoadResult => ({ status: 'conflict', state: null, gameId: null, revision })

  function load(acceptLatest = false): PersistenceLoadResult {
    try {
      const raw = storage().getItem(STORAGE_KEY)
      if (!acceptLatest && (blocked || (initialized && raw !== expectedRaw) ||
        (!initialized && unknownAfterReadFailure && raw !== null))) {
        blocked = true
        return conflictLoad()
      }
      const result = parseSavedStateResult(raw)
      expectedRaw = raw
      revision = result.revision
      activeGameId = result.gameId
      initialized = true
      blocked = result.status === 'invalid' || result.status === 'unsupported'
      return result
    } catch {
      if (!initialized) unknownAfterReadFailure = true
      return { status: 'unavailable', state: null, gameId: null, revision }
    }
  }

  function check(): PersistenceCheckResult {
    if (blocked) return { status: 'conflict', revision }
    if (!initialized) {
      const result = load()
      if (result.status === 'unavailable') return { status: 'unavailable', revision }
      return { status: blocked ? 'conflict' : 'unchanged', revision }
    }
    try {
      if (storage().getItem(STORAGE_KEY) !== expectedRaw) blocked = true
      return { status: blocked ? 'conflict' : 'unchanged', revision }
    } catch {
      return { status: 'unavailable', revision }
    }
  }

  function write(state: SavedState | null, identity: string, restoring = false): PersistenceWriteResult {
    if (!isValidIdentity(options.sessionId) || !isValidIdentity(identity)) return outcome('invalid')
    const baseline = check()
    if (baseline.status === 'conflict') return outcome('conflict')
    // A confirmed New Game changes the in-memory identity even when storage is full.
    if (state === null) activeGameId = identity
    if (baseline.status === 'unavailable') return outcome('unavailable')
    if (!restoring && activeGameId !== null && activeGameId !== identity) {
      blocked = true
      return outcome('conflict')
    }
    const serialized = state === null ? null : serializeSavedState(state)
    if (state !== null && serialized === null) return outcome('invalid')
    if (revision >= Number.MAX_SAFE_INTEGER) return outcome('invalid')
    try {
      const target = storage()
      const nextRevision = revision + 1
      const data: Record<string, unknown> = serialized === null
        ? { version: STORAGE_VERSION, gameId: identity }
        : JSON.parse(serialized)
      data.persistence = { revision: nextRevision, sessionId: options.sessionId,
        kind: state === null ? 'tombstone' : 'snapshot' }
      const raw = JSON.stringify(data)
      if (!isBoundedSavedRaw(raw)) return outcome('invalid')
      // Best effort only: another tab can still write between this comparison and setItem.
      if (target.getItem(STORAGE_KEY) !== expectedRaw) {
        blocked = true
        return outcome('conflict')
      }
      target.setItem(STORAGE_KEY, raw)
      // If readback itself fails, only these exact bytes are safe to retry against.
      expectedRaw = raw
      revision = nextRevision
      activeGameId = identity
      // Verify our write was retained; failed verification must not claim a confirmed save.
      let retained: string | null
      try { retained = target.getItem(STORAGE_KEY) }
      catch { return outcome('unavailable') }
      if (retained !== raw) { blocked = true; return outcome('conflict') }
      return outcome('saved')
    } catch {
      return outcome('unavailable')
    }
  }

  return {
    load,
    check,
    save: state => write(state, state.gameId),
    restore: state => write(state, state.gameId, true),
    clear: gameId => write(null, gameId),
    takeover: () => load(true),
    handleStorageEvent(event) {
      if (event.key !== null && event.key !== STORAGE_KEY) return { status: 'unchanged' }
      if (event.storageArea != null) {
        try { if (event.storageArea !== storage()) return { status: 'unchanged' } }
        catch { /* The event still provides a read-only change signal when acquisition is unavailable. */ }
      }
      if (!initialized || event.newValue !== expectedRaw) blocked = true
      return { status: blocked ? 'conflict' : 'unchanged' }
    },
  }
}
