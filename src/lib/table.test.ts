import { describe, expect, it } from 'vitest'
import { arrange, DEFAULT_TABLE, shiftSeat } from './layout'
import { describeChange, applyAction, reverseAction, type Action } from './actions'
import { inNativeShell, readBackup } from './platform'
import { createPlayers } from './game'
import { exportGameBackup, exportPodBackup, parseBackup, MAX_BACKUP_BYTES } from './backup'
import { parseSavedState, serializeSavedState, type SavedState } from './storage'

const configs = ['One', 'Two', 'Three'].map((name) => ({
  name,
  color: '#15803d',
  commanders: [],
  tracks: ['Mana'],
}))
const pod = { players: configs, startingLife: 40 }
const state: SavedState = {
  gameId: 'table',
  players: createPlayers(configs, 40, 'table'),
  startingLife: 40,
  monarchId: null,
  initiativeId: 1,
  dayNight: 'night',
  table: DEFAULT_TABLE,
}

describe('seat geometry', () => {
  it.each([2, 3, 4, 5, 6])('fills the tabletop with %i non-overlapping seats', (count) => {
    for (const layout of ['rows', 'sides', 'around', 'auto'] as const) {
      const { seats } = arrange(count, layout, true)
      expect(seats).toHaveLength(count)
      expect(seats.reduce((sum, s) => sum + s.w * s.h, 0)).toBeCloseTo(1)
      for (const [index, a] of seats.entries()) {
        expect(Math.max(a.x + a.w, a.y + a.h)).toBeLessThanOrEqual(1.001)
        for (const b of seats.slice(index + 1)) {
          expect(
            a.x + a.w <= b.x + 0.001 ||
              b.x + b.w <= a.x + 0.001 ||
              a.y + a.h <= b.y + 0.001 ||
              b.y + b.h <= a.y + 0.001
          ).toBe(true)
        }
      }
    }
  })
  it('uses long edges for tall, dense tables and preserves player identity on swaps', () => {
    expect(arrange(6, 'auto', true).seats.map((s) => s.angle)).toEqual([90, 90, 90, 270, 270, 270])
    expect(arrange(6, 'auto', false).seats[1].angle).toBe(180)
    expect(shiftSeat(state.players, 0, 2)[2]).toBe(state.players[0])
  })
})

describe('table changes', () => {
  it('describes each applied change using the affected player and commander', () => {
    const commanderId = state.players[0].commanders[0].id
    const actions: [Action, string][] = [
      [{ type: 'life', playerId: 0, delta: -3 }, 'One lost 3 life. 37 life remaining.'],
      [{ type: 'life', playerId: 1, delta: 2 }, 'Two gained 2 life. 42 life remaining.'],
      [{ type: 'poison', playerId: 0, delta: 3 }, 'One: +3 poison (3).'],
      [{ type: 'commanderTax', playerId: 0, commanderId, delta: 2 }, 'One, Commander slot 1: tax +2 (2).'],
      [
        { type: 'commanderDamage', playerId: 1, commanderId, delta: 5 },
        'Two: +5 damage from One, Commander slot 1 (5).',
      ],
      [{ type: 'track', playerId: 0, name: 'Mana', delta: 1 }, 'One: +1 Mana.'],
      [{ type: 'group', ids: [0, 1], delta: 1 }, 'One +1 life, Two +1 life'],
    ]
    for (const [action, message] of actions) {
      const change = applyAction(state.players, action)
      expect(describeChange(change.players, change.entry!)).toBe(message)
      const previous = reverseAction(change.players, change.entry!)
      expect(previous[0]).toEqual(state.players[0])
      expect(previous[1].commanderDamage[commanderId] ?? 0).toBe(0)
      expect(previous[1].life).toBe(40)
    }
  })

  it('skips eliminated seats and missing or empty counters without history', () => {
    const players = state.players.map((player, i) => ({ ...player, out: i === 0 }))
    expect(applyAction(players, { type: 'group', ids: [0], delta: 5 }).entry).toBeNull()
    for (const name of ['Missing', 'Mana']) {
      expect(applyAction(players, { type: 'track', playerId: 0, name, delta: -1 })).toEqual({
        players,
        entry: null,
      })
    }
    const withTurn = { ...state, players, turn: { number: 8, playerId: 2 } }
    expect(parseSavedState(serializeSavedState(withTurn))).toEqual(withTurn)
    expect(serializeSavedState({ ...withTurn, turn: { number: 9, playerId: 0 } })).toBeNull()
  })

  it('records a group adjustment as one exact, bounded transaction', () => {
    const players = state.players.map((p, i) => ({ ...p, life: [9999, 9998, 40][i] }))
    const change = applyAction(players, { type: 'group', ids: [0, 1, 2, 2], delta: 5 })
    expect(change.players.map((p) => p.life)).toEqual([9999, 9999, 45])
    expect(reverseAction(change.players, change.entry!)).toEqual(players)
    expect(applyAction(players, { type: 'group', ids: [0], delta: 5 }).entry).toBeNull()
  })
  it('restores an optional counter by name even if the player changed seats', () => {
    const change = applyAction(state.players, { type: 'track', playerId: 0, name: 'Mana', delta: 3 })
    expect(change.players[0].counters?.[0].value).toBe(3)
    expect(reverseAction(shiftSeat(change.players, 0, 1), change.entry!)[1]).toEqual(state.players[0])
  })
})

describe('backup review', () => {
  it('does not read oversized files and rejects a malformed body', async () => {
    const text = async () => {
      throw Error('must not be called')
    }
    expect(await readBackup({ size: MAX_BACKUP_BYTES + 1, text })).toBeNull()
    expect(await readBackup({ size: 4, text: async () => 'null' })).toBeNull()
  })

  it('only opts out of web caching inside an actual native runtime', () => {
    expect(inNativeShell({})).toBe(false)
    expect(inNativeShell({ Capacitor: { isNativePlatform: () => false } })).toBe(false)
    expect(inNativeShell({ Capacitor: { isNativePlatform: () => true } })).toBe(true)
  })

  it('round trips tables and configurations, rejects tampering, unsafe art and unknown versions', () => {
    const result = exportGameBackup(state, pod)
    if (result.status !== 'exported') throw Error('export failed')
    expect(parseBackup(result.json)).toMatchObject({ kind: 'game', state, pod })
    const snapshot = parseSavedState(serializeSavedState({ ...state, originalPod: pod }))!
    expect(snapshot.originalPod).toEqual(pod)
    expect(exportGameBackup(snapshot)).toEqual(result)
    const encoded = JSON.parse(result.json)
    for (const mutate of [
      (v: typeof encoded) => v.version++,
      (v: typeof encoded) => v.pod.players.pop(),
      (v: typeof encoded) => (v.data.originalPod = pod),
      (v: typeof encoded) => (v.data.players[0].life = 2.5),
      (v: typeof encoded) => (v.data.players[0].commanders[0].id = 'wrong'),
      (v: typeof encoded) =>
        (v.data.players[0].commanders[0].art = { name: 'x', imageUrl: 'https://example.test/art' }),
      (v: typeof encoded) => (v.pod.players[1].tracks = ['Mana', 'Mana']),
      (v: typeof encoded) => (v.data.players[0].counters[0].value = -1),
      (v: typeof encoded) => (v.data.table.layout = 'unknown'),
    ]) {
      const invalid = structuredClone(encoded)
      mutate(invalid)
      expect(parseBackup(JSON.stringify(invalid))).toBeNull()
    }
    const setup = exportPodBackup(pod)
    if (setup.status !== 'exported') throw Error('export failed')
    expect(parseBackup(setup.json)).toEqual({ kind: 'pod', pod })
    for (const invalid of ['{bad', 'null', ' '.repeat(MAX_BACKUP_BYTES) + result.json])
      expect(parseBackup(invalid)).toBeNull()
    expect(parseSavedState(serializeSavedState(state))).toEqual(state)
  })
})
