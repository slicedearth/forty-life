import type { CommanderCard, CommanderInstance, HistoryEntry, Player, SeatPreferences } from './types'
import { MAX_PLAYER_NAME_LENGTH, normalizePlayerName } from './security'
import { appliedValue, isIntegerInRange, MIN_LIFE } from './numeric'

export const MAX_HISTORY = 50

export interface PlayerConfig extends SeatPreferences {
  tracks?: string[]
  secondSlot?: boolean
  name: string
  color: string
  commanders: CommanderCard[]
}

export interface PlayerUpdate {
  players: Player[]
  appliedDelta: number
}

export function newGameId(): string {
  // randomUUID is unavailable over plain HTTP during LAN development.
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
}

export function createCommander(gameId: string, ownerId: number, slot: number, art: CommanderCard | null = null): CommanderInstance {
  return { id: `${gameId}:p${ownerId}:c${slot}`, ownerId, controllerId: ownerId, art, tax: 0 }
}

export function preferences(config: SeatPreferences): SeatPreferences {
  const { rotation, focus, shade } = config
  return {
    ...(rotation !== undefined && { rotation }),
    ...(focus !== undefined && { focus }),
    ...(shade !== undefined && { shade }),
  }
}

export function createPlayers(configs: PlayerConfig[], life: number, gameId = newGameId()): Player[] {
  if (!isIntegerInRange(life, 1)) throw new RangeError('Starting life must be a whole number from 1 to 9999.')
  return configs.slice(0, 6).map((config, index) => ({
    ...preferences(config),
    ...(config.tracks?.length && {counters: config.tracks.map(name => ({name, value: 0}))}),
    id: index,
    name: normalizePlayerName(config.name, `Player ${index + 1}`),
    color: config.color,
    life,
    poison: 0,
    commanderDamage: {},
    legacyCommanderDamage: {},
    commanders: Array.from({ length: config.secondSlot ? 2 : Math.max(1, Math.min(2, config.commanders.length)) },
      (_, slot) => createCommander(gameId, index, slot, config.commanders[slot] ?? null)),
  }))
}

export function appendHistory(history: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  if (entry.delta === 0) return history
  return [...history.slice(-MAX_HISTORY + 1), entry]
}

function updateNumber(players: Player[], playerId: number, field: 'life' | 'poison', delta: number): PlayerUpdate {
  let appliedDelta = 0
  const next = players.map(player => {
    if (player.id !== playerId) return player
    const value = appliedValue(player[field], delta, field === 'life' ? MIN_LIFE : 0)
    appliedDelta = value - player[field]
    return appliedDelta ? { ...player, [field]: value } : player
  })
  return { players: appliedDelta ? next : players, appliedDelta }
}

export function applyLifeDelta(players: Player[], playerId: number, delta: number): PlayerUpdate {
  return updateNumber(players, playerId, 'life', delta)
}

export function applyPoisonDelta(players: Player[], playerId: number, delta: number): PlayerUpdate {
  return updateNumber(players, playerId, 'poison', delta)
}

export function applyCommanderDamageDelta(players: Player[], playerId: number, commanderId: string, delta: number): PlayerUpdate {
  if (!players.some(p => p.commanders.some(c => c.id === commanderId))) return { players, appliedDelta: 0 }
  let appliedDelta = 0
  const next = players.map(player => {
    if (player.id !== playerId) return player
    const current = player.commanderDamage[commanderId] ?? 0
    const value = appliedValue(current, delta)
    appliedDelta = value - current
    return appliedDelta ? { ...player, commanderDamage: { ...player.commanderDamage, [commanderId]: value } } : player
  })
  return { players: appliedDelta ? next : players, appliedDelta }
}

export function applyCommanderTaxDelta(players: Player[], playerId: number, commanderId: string, delta: number): PlayerUpdate {
  let appliedDelta = 0
  const next = players.map(player => {
    if (player.id !== playerId) return player
    const commanders = player.commanders.map(commander => {
      if (commander.id !== commanderId) return commander
      const tax = appliedValue(commander.tax, delta)
      appliedDelta = tax - commander.tax
      return appliedDelta ? { ...commander, tax } : commander
    })
    return appliedDelta ? { ...player, commanders } : player
  })
  return { players: appliedDelta ? next : players, appliedDelta }
}

export function undoHistoryEntry(players: Player[], entry: HistoryEntry): Player[] {
  switch (entry.type) {
    case 'life': return applyLifeDelta(players, entry.playerId, -entry.delta).players
    case 'poison': return applyPoisonDelta(players, entry.playerId, -entry.delta).players
    case 'commanderDamage': return applyCommanderDamageDelta(players, entry.playerId, entry.commanderId, -entry.delta).players
    case 'commanderTax': return applyCommanderTaxDelta(players, entry.playerId, entry.commanderId, -entry.delta).players
  }
}

export function resetPlayers(players: Player[], startingLife: number): Player[] {
  if (!isIntegerInRange(startingLife, 1)) return players
  return players.map(player => ({
    ...player,
    life: startingLife,
    ...(player.out !== undefined && { out: false }),
    ...(player.counters && { counters: player.counters.map(counter => ({...counter,value:0})) }),
    poison: 0,
    commanderDamage: {},
    legacyCommanderDamage: {},
    commanders: player.commanders.map(commander => ({ ...commander, tax: 0, controllerId: commander.ownerId })),
  }))
}

export function renamePlayer(players: Player[], playerId: number, name: string): Player[] {
  return players.map(player => player.id === playerId ? { ...player, name: name.slice(0, MAX_PLAYER_NAME_LENGTH) } : player)
}

/** Artwork edits never remove an in-game commander instance. */
export function updatePlayerCommanders(players: Player[], playerId: number, cards: CommanderCard[], gameId: string): Player[] {
  return players.map(player => {
    if (player.id !== playerId) return player
    const commanders = [...player.commanders]
    if (cards.length > 1 && commanders.length === 1) {
      commanders.push(createCommander(gameId, playerId, 1))
    }
    return { ...player, commanders: commanders.map((commander, slot) => ({ ...commander, art: cards[slot] ?? null })) }
  })
}

export function addCommanderSlot(players: Player[], playerId: number, gameId: string): Player[] {
  return players.map(player => player.id === playerId && player.commanders.length < 2
    ? { ...player, commanders: [...player.commanders, createCommander(gameId, playerId, player.commanders.length)] } : player)
}

export function setCommanderController(players: Player[], commanderId: string, controllerId: number): Player[] {
  if (!players.some(player => player.id === controllerId)) return players
  return players.map(player => ({
    ...player,
    commanders: player.commanders.map(commander =>
      commander.id === commanderId ? { ...commander, controllerId } : commander),
  }))
}

export function resolveLegacyDamage(players: Player[], recipientId: number, ownerId: number, allocations: Record<string, number>): Player[] {
  const recipient = players.find(p => p.id === recipientId)
  const owner = players.find(p => p.id === ownerId)
  const total = recipient?.legacyCommanderDamage[ownerId]
  if (!recipient || total === undefined || !owner || Object.keys(allocations).length !== owner.commanders.length) return players
  if (owner.commanders.some(c => !isIntegerInRange(allocations[c.id])) || Object.keys(allocations).some(id => !owner.commanders.some(c => c.id === id))) return players
  if (Object.values(allocations).reduce((sum, value) => sum + value, 0) !== total) return players
  if (owner.commanders.some(c => !isIntegerInRange((recipient.commanderDamage[c.id] ?? 0) + allocations[c.id]))) return players
  return players.map(player => {
    if (player.id !== recipientId) return player
    const legacyCommanderDamage = { ...player.legacyCommanderDamage }
    delete legacyCommanderDamage[ownerId]
    const commanderDamage = { ...player.commanderDamage }
    for (const [id, value] of Object.entries(allocations)) commanderDamage[id] = (commanderDamage[id] ?? 0) + value
    return { ...player, legacyCommanderDamage, commanderDamage }
  })
}

export function isPlayerLethal(player: Player): boolean {
  return player.life <= 0 || player.poison >= 10 || Object.values(player.commanderDamage).some(damage => damage >= 21)
}
