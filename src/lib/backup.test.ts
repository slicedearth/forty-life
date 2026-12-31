import { afterEach, describe, expect, it, vi } from 'vitest'
import { BACKUP_VERSION, exportGameBackup, exportPodBackup } from './backup'
import { parseSavedState } from './storage'
function game() {
  return parseSavedState(JSON.stringify({ version: 1, startingLife: 40,
    players: [0, 1].map(id => ({ id, name: 'Player', color: '#b91c1c', commanders: [],
      commanderTax: [2, 4], commanderDamage: { [1 - id]: 21 }, life: 40, poison: 0 })) }))!
}
afterEach(() => vi.unstubAllGlobals())
describe('bounded backup exports', () => {
  it('exports versioned game with ambiguous damage preserved', () => {
    const state = game()
    const result = exportGameBackup(state)
    expect(result.status).toBe('exported')
    if (result.status !== 'exported') throw new Error('Expected backup')
    const parsed = JSON.parse(result.json)
    expect(parsed).toMatchObject({ format: 'forty-life-backup', version: BACKUP_VERSION, kind: 'game' })
    expect(parseSavedState(JSON.stringify(parsed.data))).toEqual(state)
    expect(parsed.data.players[0].legacyCommanderDamage).toEqual({ 1: 21 })
    expect(result.filename).toBe('forty-life-game-backup.json')
  })
  it('exports configuration only', () => {
    const pod = { startingLife: 40, players: [0, 1].map(() => ({ name: 'Player', color: '#b91c1c', commanders: [] })) }
    const result = exportPodBackup(pod)
    const bundled = exportGameBackup(game(), pod)
    expect(result.status).toBe('exported')
    expect(bundled.status).toBe('exported')
    if (result.status !== 'exported' || bundled.status !== 'exported') throw new Error('Expected backups')
    expect(JSON.parse(result.json)).toMatchObject({ kind: 'pod', data: { version: 3, ...pod } })
    expect(JSON.parse(bundled.json).pod).toEqual({ version: 3, ...pod })
  })
  it('rejects invalid and oversized data', () => {
    expect(exportGameBackup({ ...game(), startingLife: -1 }).status).toBe('invalid')
    expect(exportGameBackup({ ...game(), gameId: 'x'.repeat(300_000) }).status).toBe('invalid')
    expect(exportPodBackup({ startingLife: 40.5, players: [] }).status).toBe('invalid')
    expect(exportGameBackup(game(), { startingLife: 0, players: [] }).status).toBe('invalid')
  })
  it('exports a valid in-memory game without acquiring storage', () => {
    vi.stubGlobal('localStorage', undefined)
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked') } })
    expect(exportGameBackup(game()).status).toBe('exported')
  })
})
