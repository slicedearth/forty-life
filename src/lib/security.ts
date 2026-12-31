export const MAX_PLAYER_NAME_LENGTH = 40

export function normalizePlayerName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  return value.trim().slice(0, MAX_PLAYER_NAME_LENGTH) || fallback
}

export function normalizeScryfallImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null

  try {
    const url = new URL(value)
    return url.origin === 'https://cards.scryfall.io' && !url.username && !url.password &&
      url.href.length <= 2048 ? url.href : null
  } catch {
    return null
  }
}
