export const layouts = ['auto', 'rows', 'sides', 'around'] as const
export const themes = ['artwork', 'classic', 'minimal'] as const
export type Layout = (typeof layouts)[number]
export type Theme = (typeof themes)[number]
export interface TableOptions {
  layout: Layout
  theme: Theme
  haptics: 'off' | 'light' | 'strong'
}
export const DEFAULT_TABLE: TableOptions = { layout: 'auto', theme: 'artwork', haptics: 'light' }

export interface Seat {
  x: number
  y: number
  w: number
  h: number
  angle: number
}

// Normalized rectangles share the same coordinates in setup and on the live table.
// The central tools live in the gap between the two banks, never over a seat.
export function arrange(count: number, layout: Layout, tall: boolean) {
  const vertical = layout === 'sides' || (layout === 'auto' && tall && count >= 5)
  const first = Math.floor(count / 2)
  const seats: Seat[] = []
  for (const bank of [0, 1]) {
    const size = bank === 0 ? first : count - first
    for (let i = 0; i < size; i++) {
      if (vertical) {
        seats.push({ x: bank / 2, y: i / size, w: 0.5, h: 1 / size, angle: bank ? 270 : 90 })
      } else {
        const side =
          layout === 'around' &&
          size > 1 &&
          (i === 0 || i === size - 1) &&
          (size === 3 || (bank === 0 ? i === 1 : i === 0))
        const angle = side ? (i === 0 ? 90 : 270) : bank ? 0 : 180
        seats.push({ x: i / size, y: bank / 2, w: 1 / size, h: 0.5, angle })
      }
    }
  }
  return { seats, vertical, first }
}

export function shiftSeat<T>(players: T[], from: number, to: number) {
  if (!players[from] || !players[to] || from === to) return players
  const next = players.slice()
  next[from] = players[to]
  next[to] = players[from]
  return next
}

export function parseTable(value: unknown): TableOptions | null {
  if (
    !value ||
    typeof value !== 'object' ||
    !('layout' in value) ||
    !('theme' in value) ||
    !('haptics' in value)
  )
    return null
  const layout = layouts.find((item) => item === value.layout)
  const theme = themes.find((item) => item === value.theme)
  const haptics = value.haptics
  if (!theme || !layout || (haptics !== 'off' && haptics !== 'light' && haptics !== 'strong')) return null
  return { layout, theme, haptics }
}
