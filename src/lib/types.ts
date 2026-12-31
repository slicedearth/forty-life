/** How a commander pairs with a second commander, derived from its oracle text. */
export type PartnerMode =
  | 'partner'
  | 'partner-with'
  | 'background'
  | 'friends-forever'
  | 'doctors-companion'
  | 'time-lord-doctor'
  | null

export interface CommanderCard {
  name: string
  imageUrl: string
  partnerMode: PartnerMode
  /** Only set when partnerMode is 'partner-with' — the exact card it pairs with. */
  partnerWithName: string | null
}

export interface SeatPreferences {
  rotation?: number
  focus?: number
  shade?: number
}

export interface Player extends SeatPreferences {
  counters?: { name: string; value: number }[]
  out?: boolean
  id: number
  name: string
  life: number
  color: string
  poison: number
  commanderDamage: Record<string, number>
  /** Old partner totals need the table's allocation before lethal evaluation. */
  legacyCommanderDamage: Record<number, number>
  commanders: CommanderInstance[]
}

export interface CommanderInstance {
  id: string
  ownerId: number
  controllerId: number
  art: CommanderCard | null
  tax: number
}

export function commanderLabel(commander: CommanderInstance, index: number): string {
  return `${commander.art?.name ?? 'Commander'} (${index + 1})`
}

export type HistoryEntry =
  | { type: 'life'; playerId: number; delta: number }
  | { type: 'poison'; playerId: number; delta: number }
  | { type: 'commanderDamage'; playerId: number; commanderId: string; delta: number }
  | { type: 'commanderTax'; playerId: number; commanderId: string; delta: number }

export const PLAYER_COLORS = [
  '#b91c1c', // red
  '#c2410c', // orange
  '#a16207', // gold
  '#15803d', // green
  '#0e7490', // cyan
  '#1d4ed8', // blue
  '#6d28d9', // violet
  '#be185d', // pink
]

export const COLOR_NAMES = ['Red', 'Orange', 'Gold', 'Green', 'Cyan', 'Blue', 'Violet', 'Pink']
