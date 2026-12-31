import type { HistoryEntry, Player } from './types'
import {
  applyCommanderDamageDelta,
  applyCommanderTaxDelta,
  applyLifeDelta,
  applyPoisonDelta,
  undoHistoryEntry,
} from './game'
import { appliedValue } from './numeric'

type TrackChange = { type: 'track'; playerId: number; name: string; delta: number }
type Single = HistoryEntry | TrackChange
export type Action = Single | { type: 'group'; ids: number[]; delta: number }
export type Transaction = Single | { type: 'group'; changes: { playerId: number; delta: number }[] }
export interface Change {
  players: Player[]
  entry: Transaction | null
}

function track(players: Player[], { playerId, name, delta }: TrackChange) {
  const current = players.find((p) => p.id === playerId)?.counters?.find((c) => c.name === name)
  if (!current) return { players, appliedDelta: 0 }
  const value = appliedValue(current.value, delta)
  const next = players.map((player) =>
    player.id !== playerId
      ? player
      : {
          ...player,
          counters: player.counters?.map((c) => (c.name === name ? { ...c, value } : c)),
        }
  )
  return { players: next, appliedDelta: value - current.value }
}

function applyOne(players: Player[], action: Single) {
  const { playerId, delta } = action
  switch (action.type) {
    case 'life':
      return applyLifeDelta(players, playerId, delta)
    case 'poison':
      return applyPoisonDelta(players, playerId, delta)
    case 'commanderDamage':
      return applyCommanderDamageDelta(players, playerId, action.commanderId, delta)
    case 'commanderTax':
      return applyCommanderTaxDelta(players, playerId, action.commanderId, delta)
    case 'track':
      return track(players, action)
  }
}

export function applyAction(players: Player[], action: Action): Change {
  const unchanged = { players, entry: null }
  if (action.type === 'group') {
    const changes = []
    let next = players
    for (const playerId of new Set(action.ids)) {
      if (players.find((p) => p.id === playerId)?.out) continue
      const result = applyLifeDelta(next, playerId, action.delta)
      if (result.appliedDelta) changes.push({ playerId, delta: result.appliedDelta })
      next = result.players
    }
    return changes.length ? { players: next, entry: { type: 'group', changes } } : unchanged
  }
  const result = applyOne(players, action)
  return result.appliedDelta
    ? { players: result.players, entry: { ...action, delta: result.appliedDelta } }
    : unchanged
}

export function reverseAction(players: Player[], entry: Transaction) {
  if (entry.type === 'group')
    return entry.changes.reduce(
      (next, change) => applyLifeDelta(next, change.playerId, -change.delta).players,
      players
    )
  if (entry.type === 'track') return track(players, { ...entry, delta: -entry.delta }).players
  return undoHistoryEntry(players, entry)
}

export function signed(value: number) {
  return value > 0 ? '+' + value : String(value)
}

export function describeChange(players: Player[], entry: Transaction) {
  if (entry.type === 'group')
    return entry.changes
      .map(
        (change) => players.find((p) => p.id === change.playerId)?.name + ' ' + signed(change.delta) + ' life'
      )
      .join(', ')
  const player = players.find((p) => p.id === entry.playerId)!
  if (entry.type === 'life') {
    const direction = entry.delta > 0 ? 'gained' : 'lost'
    return `${player.name} ${direction} ${Math.abs(entry.delta)} life. ${player.life} life remaining.`
  }
  if (entry.type === 'poison') return `${player.name}: ${signed(entry.delta)} poison (${player.poison}).`
  if (entry.type === 'track') return `${player.name}: ${signed(entry.delta)} ${entry.name}.`
  const owner = players.find((p) => p.commanders.some((c) => c.id === entry.commanderId))!
  const index = owner.commanders.findIndex((c) => c.id === entry.commanderId)
  const commander = owner.commanders[index]
  const source = `${owner.name}, ${commander.art?.name ?? 'Commander'} slot ${index + 1}`
  return entry.type === 'commanderTax'
    ? `${source}: tax ${signed(entry.delta)} (${commander.tax}).`
    : `${player.name}: ${signed(entry.delta)} damage from ${source} (${player.commanderDamage[commander.id]}).`
}
