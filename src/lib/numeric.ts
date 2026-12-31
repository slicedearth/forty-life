export const MAX_TRACKED_VALUE = 9999
export const MIN_LIFE = -9999

export function isIntegerInRange(value: unknown, min = 0, max = MAX_TRACKED_VALUE): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

export function appliedValue(current: number, delta: number, min = 0): number {
  if (!Number.isSafeInteger(delta)) return current
  return Math.max(min, Math.min(MAX_TRACKED_VALUE, current + delta))
}

export function parseStartingLife(input: string, preset: number): { value: number | null; error: string | null } {
  const text = input.trim()
  const value = text === '' ? preset : /^\d+$/.test(text) ? Number(text) : NaN
  return isIntegerInRange(value, 1)
    ? { value, error: null }
    : { value: null, error: 'Enter a whole starting life total from 1 to 9999.' }
}
