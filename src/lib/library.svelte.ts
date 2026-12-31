import { validatedPod } from './backup'
import { POD_STORAGE_VERSION, type SavedPod } from './storage'
import type { PlayerConfig } from './game'

const KEY = 'forty-life-library'
const LIMIT = 20

interface Collection {
  pods: { label: string; pod: SavedPod }[]
  profiles: PlayerConfig[]
}

function valid(value: Collection) {
  const lists = [value?.pods, value?.profiles]
  if (!lists.every((list) => Array.isArray(list) && list.length <= LIMIT)) return false
  return (
    value.pods.every(
      (item) =>
        typeof item?.label === 'string' &&
        item.label.trim() &&
        item.label.length <= 40 &&
        validatedPod({ version: POD_STORAGE_VERSION, ...item.pod })
    ) &&
    value.profiles.every((profile) =>
      validatedPod({
        version: POD_STORAGE_VERSION,
        startingLife: 40,
        players: [profile, profile],
      })
    )
  )
}

// Separate from the last-started pod. Never overwrite a newer or unreadable collection.
export class Library {
  items = $state.raw<Collection>({ pods: [], profiles: [] })
  error = $state('')
  private initial: string | null | undefined
  private store: Storage | undefined

  constructor(storage?: Storage) {
    try {
      this.store = storage ?? globalThis.localStorage
      const raw = this.store.getItem(KEY)
      if (raw !== null) {
        if (raw.length > 1024 * 1024) throw Error()
        const record = JSON.parse(raw)
        if (record.version !== 1 || !valid(record.items)) throw Error()
        this.items = record.items
      }
      this.initial = raw
    } catch {
      this.error = 'Saved library unavailable. Existing records are unchanged.'
    }
  }

  save(items: Collection) {
    if (!valid(items)) {
      this.error = 'Check the names and selections. Up to 20 pods and 20 profiles can be saved.'
      return false
    }
    try {
      if (!this.store || this.initial === undefined || this.store.getItem(KEY) !== this.initial) {
        this.error = 'Library changed or unavailable. Reload before editing it.'
        return false
      }
      const raw = JSON.stringify({ version: 1, items })
      if (raw.length > 1024 * 1024) throw Error()
      this.store.setItem(KEY, raw)
      this.initial = raw
      this.items = items
      this.error = ''
      return true
    } catch {
      this.error = 'Could not save the library. Your current table is still available.'
      return false
    }
  }
}
