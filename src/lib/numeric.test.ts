import { describe, expect, it } from 'vitest'
import { appliedValue, isIntegerInRange, parseStartingLife } from './numeric'

describe('numeric contract', () => {
  it.each(['0', '-1', '20.5', '1e3', '10000', '999999999999999999999', 'NaN'])('rejects custom %s with a field error', input => {
    expect(parseStartingLife(input, 40)).toEqual({ value: null, error: expect.any(String) })
  })
  it.each([['', 40], ['  ', 20], ['1', 1], ['9999', 9999], ['37', 37]])('accepts preset/custom %s', (input, expected) => {
    expect(parseStartingLife(String(input), Number(expected))).toEqual({ value: expected, error: null })
  })
  it('keeps life signed and counters nonnegative with exact boundary deltas', () => {
    expect(appliedValue(-9998, -5, -9999)).toBe(-9999)
    expect(appliedValue(9998, 5)).toBe(9999)
    expect(appliedValue(0, -5)).toBe(0)
    expect(appliedValue(40, Infinity)).toBe(40)
    expect(isIntegerInRange(20.5)).toBe(false)
  })
})
