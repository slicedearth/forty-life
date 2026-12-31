import { PLAYER_COLORS, type CommanderCard, type CommanderInstance, type PartnerMode, type Player } from './types'
import type { PlayerConfig } from './game'
import { parseTable, type TableOptions } from './layout'
import { normalizePlayerName, normalizeScryfallImageUrl } from './security'
import { isIntegerInRange, MIN_LIFE } from './numeric'

export const STORAGE_KEY = 'mtg-life-counter'
export const STORAGE_VERSION = 3
export const POD_STORAGE_KEY = 'forty-life-last-pod'
export const POD_STORAGE_VERSION = 3
export const MAX_SAVED_BYTES = 256 * 1024
const MAX_ID_LENGTH = 128
const PARTNER_MODES: PartnerMode[] = [null, 'partner', 'partner-with', 'background',
  'friends-forever', 'doctors-companion', 'time-lord-doctor']

export type StorageReader = Pick<Storage, 'getItem'>
export type StorageWriter = Pick<Storage, 'setItem'>
export type StorageRemover = Pick<Storage, 'removeItem'>
export interface SavedState {
  originalPod?: SavedPod
  table?: TableOptions
  turn?: {playerId:number; number:number}
  gameId: string
  players: Player[]
  startingLife: number
  monarchId: number | null
  initiativeId: number | null
  dayNight: 'day' | 'night'
}
export interface SavedPod { players: PlayerConfig[]; startingLife: number; table?: TableOptions }
export type LoadStatus = 'loaded' | 'migrated' | 'missing' | 'cleared' | 'invalid' | 'unsupported' | 'unavailable'
export interface SavedStateReadResult {
  status: LoadStatus
  state: SavedState | null
  gameId: string | null
  revision: number
}
export interface SavedPodReadResult { status: Exclude<LoadStatus, 'cleared'>; pod: SavedPod | null }
export interface PersistenceMetadata { revision: number; sessionId: string; kind: 'snapshot' | 'tombstone' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
export function isValidIdentity(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH &&
    /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value)
}
export function isBoundedSavedRaw(raw: string): boolean {
  return raw.length <= MAX_SAVED_BYTES && new TextEncoder().encode(raw).byteLength <= MAX_SAVED_BYTES
}
function parseRaw(raw: string): Record<string, unknown> | null {
  if (!isBoundedSavedRaw(raw)) return null
  const value: unknown = JSON.parse(raw)
  return isRecord(value) ? value : null
}
function validCount(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length >= 2 && value.length <= 6
}
function legacyNumber(value: unknown, fallback: number, min = 0): number | null {
  if (value === undefined) return fallback
  return isIntegerInRange(value, min) ? value : null
}
function parseCommander(value: unknown): CommanderCard | null {
  if (!isRecord(value) || typeof value.name !== 'string' || typeof value.imageUrl !== 'string' ||
    value.imageUrl.length > 2048) return null
  const imageUrl = normalizeScryfallImageUrl(value.imageUrl)
  if (!imageUrl) return null
  return {
    name: value.name.slice(0, 200).trim(), imageUrl,
    partnerMode: PARTNER_MODES.includes(value.partnerMode as PartnerMode) ? value.partnerMode as PartnerMode : null,
    partnerWithName: typeof value.partnerWithName === 'string' ? value.partnerWithName.slice(0, 200).trim() || null : null,
  }
}
function presentation(value: Record<string, unknown>, index: number) {
  return {
    name: normalizePlayerName(value.name, `Player ${index + 1}`),
    color: typeof value.color === 'string' && PLAYER_COLORS.includes(value.color)
      ? value.color : PLAYER_COLORS[index % PLAYER_COLORS.length],
  }
}
export const MAX_TRACKS = 12

function trackNames(names: unknown): names is string[] {
  return Array.isArray(names) && names.length <= MAX_TRACKS &&
    names.every(n => typeof n === 'string' && n.trim() === n && n.length > 0 && n.length <= 24) &&
    new Set(names.map(n => n.toLowerCase())).size === names.length
}

function seatOptions(value: Record<string, unknown>) {
  const { rotation, focus, shade } = value
  if (rotation !== undefined && (!isIntegerInRange(rotation,0,270) || rotation % 90)) return null
  if (focus !== undefined && !isIntegerInRange(focus,0,100)) return null
  if (shade !== undefined && !isIntegerInRange(shade,25,85)) return null
  return {
    ...(rotation !== undefined && { rotation }),
    ...(focus !== undefined && { focus }),
    ...(shade !== undefined && { shade }),
  }
}

function parseConfig(value: unknown, index: number, strict: boolean): PlayerConfig | null {
  if (!isRecord(value)) return null
  if (strict && (!Array.isArray(value.commanders) || value.commanders.length > 2)) return null
  const cards = Array.isArray(value.commanders) ? value.commanders.slice(0, 2) : []
  const options = seatOptions(value)
  if (!options || (value.tracks !== undefined && !trackNames(value.tracks))) return null
  return {
    ...presentation(value,index), ...options,
    ...(value.tracks && { tracks: value.tracks }),
    ...(value.secondSlot === true && {secondSlot: true}),
    commanders: cards.map(parseCommander).filter((card): card is CommanderCard => card !== null),
  }
}
function holder(value: unknown, players: Player[], strict: boolean): number | null | undefined {
  if (value === null || (!strict && value === undefined)) return null
  if (typeof value === 'number' && players.some(player => player.id === value)) return value
  return strict ? undefined : null
}
function roles(value: Record<string, unknown>, players: Player[], strict: boolean) {
  const monarchId = holder(value.monarchId, players, strict)
  const initiativeId = holder(value.initiativeId, players, strict)
  if (monarchId === undefined || initiativeId === undefined ||
    (strict && value.dayNight !== 'day' && value.dayNight !== 'night')) return null
  return { monarchId, initiativeId, dayNight: value.dayNight === 'night' ? 'night' as const : 'day' as const }
}

// Stable across tabs reading the same legacy bytes; this is an identity fingerprint, not a security hash.
function legacyGameId(raw: string): string {
  let first = 2166136261
  let second = 5381
  for (let index = 0; index < raw.length; index++) {
    first = Math.imul(first ^ raw.charCodeAt(index), 16777619)
    second = Math.imul(second, 33) ^ raw.charCodeAt(index)
  }
  return `legacy-${(first >>> 0).toString(16)}-${(second >>> 0).toString(16)}`
}
function migrateState(value: Record<string, unknown>, raw: string): SavedState | null {
  if (!validCount(value.players)) return null
  const startingLife = legacyNumber(value.startingLife, 40, 1)
  if (startingLife === null) return null
  const gameId = legacyGameId(raw)
  const players: Player[] = []
  for (const [index, item] of value.players.entries()) {
    if (!isRecord(item) || (item.id !== undefined && item.id !== index)) return null
    const life = legacyNumber(item.life, startingLife, MIN_LIFE)
    const poison = legacyNumber(item.poison, 0)
    if (life === null || poison === null) return null
    if (item.commanderTax !== undefined && !Array.isArray(item.commanderTax)) return null
    if (item.commanders !== undefined && !Array.isArray(item.commanders)) return null
    const cards = Array.isArray(item.commanders) ? item.commanders : []
    const tax = Array.isArray(item.commanderTax) ? item.commanderTax : []
    if (cards.length > 2 || tax.length > 2) return null
    const commanders: CommanderInstance[] = []
    for (let slot = 0; slot < Math.max(1, cards.length, tax.length); slot++) {
      const amount = legacyNumber(tax[slot], 0)
      if (amount === null) return null
      commanders.push({ id: `${gameId}:p${index}:c${slot}`, ownerId: index, controllerId: index,
        art: parseCommander(cards[slot]), tax: amount })
    }
    players.push({ ...presentation(item, index), id: index, life, poison, commanders,
      commanderDamage: {}, legacyCommanderDamage: {} })
  }
  for (const [index, item] of value.players.entries()) {
    if (!isRecord(item)) return null
    if (item.commanderDamage === undefined) continue
    if (!isRecord(item.commanderDamage)) return null
    for (const [key, amount] of Object.entries(item.commanderDamage)) {
      const owner = Number(key)
      if (!isIntegerInRange(owner, 0, players.length - 1) || String(owner) !== key || owner === index ||
        !isIntegerInRange(amount)) return null
      if (players[owner].commanders.length === 1) {
        players[index].commanderDamage[players[owner].commanders[0].id] = amount
      } else {
        players[index].legacyCommanderDamage[owner] = amount
      }
    }
  }
  const gameRoles = roles(value, players, false)
  return gameRoles ? { gameId, startingLife, players, ...gameRoles } : null
}
function parseCurrentState(value: Record<string, unknown>): SavedState | null {
  if (!isValidIdentity(value.gameId) || !validCount(value.players) || !isIntegerInRange(value.startingLife, 1)) return null
  const gameId = value.gameId
  const players: Player[] = []
  const ids = new Set<number>()
  const commanderIds = new Set<string>()
  for (const [index, item] of value.players.entries()) {
    if (!isRecord(item) || !isIntegerInRange(item.id, 0, 5) || ids.has(item.id) ||
      !isIntegerInRange(item.life, MIN_LIFE) || !isIntegerInRange(item.poison) ||
      !Array.isArray(item.commanders) || item.commanders.length < 1 || item.commanders.length > 2 ||
      !isRecord(item.commanderDamage) || !isRecord(item.legacyCommanderDamage)) return null
    ids.add(item.id)
    const commanders: CommanderInstance[] = []
    for (const [slot, instance] of item.commanders.entries()) {
      if (!isRecord(instance) || typeof instance.id !== 'string' || commanderIds.has(instance.id) ||
        instance.id !== `${gameId}:p${item.id}:c${slot}` ||
        instance.ownerId !== item.id || !isIntegerInRange(instance.controllerId, 0, 5) ||
        !isIntegerInRange(instance.tax)) return null
      commanderIds.add(instance.id)
      commanders.push({ id: instance.id, ownerId: item.id, controllerId: instance.controllerId,
        tax: instance.tax, art: parseCommander(instance.art) })
    }
    const options = seatOptions(item)
    if (!options || (item.out !== undefined && typeof item.out !== 'boolean')) return null
    const player: Player = { ...presentation(item,index), ...options, id:item.id, life:item.life, poison:item.poison,
      commanders, commanderDamage: {}, legacyCommanderDamage: {} }
    if (item.out !== undefined) player.out = item.out
    if (item.counters !== undefined) {
      if (!Array.isArray(item.counters) || item.counters.length > MAX_TRACKS ||
        !trackNames(item.counters.map(c => isRecord(c) ? c.name : null))) return null
      player.counters = []
      for (const counter of item.counters) {
        if (!isRecord(counter) || typeof counter.name !== 'string' || !isIntegerInRange(counter.value)) return null
        player.counters.push({name:counter.name, value:counter.value})
      }
    }
    players.push(player)
  }
  for (const [index, item] of value.players.entries()) {
    if (!isRecord(item) || !isRecord(item.commanderDamage) || !isRecord(item.legacyCommanderDamage)) return null
    const player = players[index]
    if (player.commanders.some(commander => !ids.has(commander.controllerId))) return null
    for (const [source, amount] of Object.entries(item.commanderDamage)) {
      if (!commanderIds.has(source) || !isIntegerInRange(amount)) return null
      player.commanderDamage[source] = amount
    }
    for (const [key, amount] of Object.entries(item.legacyCommanderDamage)) {
      const owner = Number(key)
      if (!isIntegerInRange(owner, 0, 5) || String(owner) !== key || !ids.has(owner) ||
        owner === player.id || !isIntegerInRange(amount) ||
        !players.some(source => source.id === owner && source.commanders.length === 2)) return null
      player.legacyCommanderDamage[owner] = amount
    }
  }
  const gameRoles = roles(value, players, true)
  if (!gameRoles) return null
  const result: SavedState = {gameId, players, startingLife:value.startingLife,...gameRoles}
  if (value.table !== undefined) {
    const table = parseTable(value.table)
    if (!table) return null
    result.table = table
  }
  if (value.originalPod !== undefined) {
    if (!isRecord(value.originalPod)) return null
    const original = parseSavedPod(JSON.stringify({...value.originalPod,version:POD_STORAGE_VERSION}))
    if (!original || original.startingLife!==result.startingLife || original.players.length!==players.length) return null
    result.originalPod = original
  }
  if (value.turn !== undefined) {
    const turn = value.turn
    if (!isRecord(turn) || !isIntegerInRange(turn.number,1) || !isIntegerInRange(turn.playerId,0,5) ||
      !players.some(p => p.id === turn.playerId && !p.out)) return null
    result.turn = {playerId:turn.playerId, number:turn.number}
  }
  return result
}
export function parsePersistenceMetadata(value: unknown): PersistenceMetadata | null {
  if (!isRecord(value) || !isIntegerInRange(value.revision, 1, Number.MAX_SAFE_INTEGER) ||
    !isValidIdentity(value.sessionId) || (value.kind !== 'snapshot' && value.kind !== 'tombstone')) return null
  return { revision: value.revision, sessionId: value.sessionId, kind: value.kind }
}
function emptyResult(status: LoadStatus): SavedStateReadResult {
  return { status, state: null, gameId: null, revision: 0 }
}
export function parseSavedStateResult(raw: string | null): SavedStateReadResult {
  if (raw === null) return emptyResult('missing')
  try {
    const value = parseRaw(raw)
    if (!value) return emptyResult('invalid')
    const legacy = value.version === undefined || value.version === 1
    if (!legacy && value.version !== 2 && value.version !== STORAGE_VERSION) {
      return emptyResult(isIntegerInRange(value.version, 4, Number.MAX_SAFE_INTEGER) ? 'unsupported' : 'invalid')
    }
    const metadata = value.persistence === undefined ? null : parsePersistenceMetadata(value.persistence)
    if (value.persistence !== undefined && (!metadata || legacy)) return emptyResult('invalid')
    if (metadata?.kind === 'tombstone') {
      if (!isValidIdentity(value.gameId) || value.players !== undefined) return emptyResult('invalid')
      return { status: 'cleared', state: null, gameId: value.gameId, revision: metadata.revision }
    }
    const state = legacy ? migrateState(value, raw) : parseCurrentState(value)
    if (!state) return emptyResult('invalid')
    return { status: legacy ? 'migrated' : 'loaded', state, gameId: state.gameId, revision: metadata?.revision ?? 0 }
  } catch {
    return emptyResult('invalid')
  }
}
export function parseSavedState(raw: string | null): SavedState | null {
  return parseSavedStateResult(raw).state
}
export function loadSavedStateResult(storage?: StorageReader): SavedStateReadResult {
  try { return parseSavedStateResult((storage ?? globalThis.localStorage).getItem(STORAGE_KEY)) }
  catch { return emptyResult('unavailable') }
}
export function loadSavedState(storage?: StorageReader): SavedState | null {
  return loadSavedStateResult(storage).state
}
export function parseSavedPodResult(raw: string | null): SavedPodReadResult {
  if (raw === null) return { status: 'missing', pod: null }
  try {
    const value = parseRaw(raw)
    if (value && isIntegerInRange(value.version, 4, Number.MAX_SAFE_INTEGER)) return { status: 'unsupported', pod: null }
    if (!value || (value.version !== 1 && value.version !== 2 && value.version !== POD_STORAGE_VERSION) || !validCount(value.players)) {
      return { status: 'invalid', pod: null }
    }
    const legacy = value.version === 1
    const startingLife = legacy ? legacyNumber(value.startingLife, 40, 1)
      : isIntegerInRange(value.startingLife, 1) ? value.startingLife : null
    const players = value.players.map((player, index) => parseConfig(player, index, !legacy))
    if (startingLife === null || players.some(player => player === null)) return { status: 'invalid', pod: null }
    const table = parseTable(value.table)
    if (value.table !== undefined && !table) return {status:'invalid',pod:null}
    return { status: legacy ? 'migrated' : 'loaded', pod: { players: players as PlayerConfig[], startingLife, ...(table && {table}) } }
  } catch { return { status: 'invalid', pod: null } }
}
export function parseSavedPod(raw: string | null): SavedPod | null { return parseSavedPodResult(raw).pod }
export function loadSavedPodResult(storage?: StorageReader): SavedPodReadResult {
  try { return parseSavedPodResult((storage ?? globalThis.localStorage).getItem(POD_STORAGE_KEY)) }
  catch { return { status: 'unavailable', pod: null } }
}
export function loadSavedPod(storage?: StorageReader): SavedPod | null { return loadSavedPodResult(storage).pod }
export function serializeSavedState(state: SavedState): string | null {
  try {
    const raw = JSON.stringify({ ...state, version: STORAGE_VERSION })
    const valid = parseSavedState(raw)
    return valid ? JSON.stringify({ version: STORAGE_VERSION, ...valid }) : null
  } catch { return null }
}
export function serializeSavedPod(pod: SavedPod): string | null {
  try {
    const valid = parseSavedPod(JSON.stringify({ ...pod, version: POD_STORAGE_VERSION }))
    return valid ? JSON.stringify({ version: POD_STORAGE_VERSION, ...valid }) : null
  } catch { return null }
}
export function saveSavedState(state: SavedState, storage?: StorageWriter): boolean {
  try {
    const raw = serializeSavedState(state)
    if (raw === null) return false
    const target = storage ?? globalThis.localStorage
    target.setItem(STORAGE_KEY, raw)
    return true
  } catch { return false }
}
export function saveSavedPod(pod: SavedPod, storage?: StorageWriter): boolean {
  try {
    const raw = serializeSavedPod(pod)
    if (raw === null) return false
    const target = storage ?? globalThis.localStorage
    target.setItem(POD_STORAGE_KEY, raw)
    return true
  } catch { return false }
}
export function clearSavedState(storage?: StorageRemover): boolean {
  try { (storage ?? globalThis.localStorage).removeItem(STORAGE_KEY); return true }
  catch { return false }
}
