import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_SAVED_BYTES, STORAGE_KEY, STORAGE_VERSION, POD_STORAGE_VERSION,
  clearSavedState, loadSavedPod, loadSavedPodResult, loadSavedState, loadSavedStateResult,
  parseSavedPod, parseSavedState, saveSavedPod, saveSavedState } from './storage'

const art = { name: 'Commander', imageUrl: 'https://cards.scryfall.io/art_crop/front/a/b/example.jpg',
  partnerMode: null, partnerWithName: null }
function legacy() {
  return { version: 1, startingLife: 40, monarchId: 0, initiativeId: null, dayNight: 'night',
    players: [0, 1].map(id => ({ id, name: `Player ${id + 1}`, color: '#b91c1c', life: 40, poison: 0,
      commanderTax: [2], commanderDamage: { [1 - id]: 21 }, commanders: id === 0 ? [art] : [] })) }
}
function current() {
  return { version: 2, gameId: 'test-game', startingLife: 40,
    monarchId: 0, initiativeId: null, dayNight: 'night',
    players: legacy().players.map((player, id) => ({
      id, name: player.name, color: player.color, life: 40, poison: 0,
      commanders: [{ id: `test-game:p${id}:c0`, ownerId: id, controllerId: id, art: id === 0 ? art : null, tax: 2 }],
      commanderDamage: { [`test-game:p${1 - id}:c0`]: 21 }, legacyCommanderDamage: {} as Record<number, number>,
    })) }
}
afterEach(() => vi.unstubAllGlobals())

describe('game codecs and migration', () => {
  it('round trips v2 identities and control', () => {
    expect(STORAGE_VERSION).toBe(3)
    const { version: _version, ...state } = current()
    state.players[0].commanders[0].controllerId = 1
    expect(parseSavedState(JSON.stringify({ version: 2, ...state }))).toEqual(state)
  })
  it('preserves single-source damage and creates an unnamed default instance', () => {
    const parsed = parseSavedState(JSON.stringify(legacy()))!
    expect(parsed.players[1].commanders).toHaveLength(1)
    expect(parsed.players[1].commanders[0].art).toBeNull()
    expect(parsed.players[1].commanderDamage).toEqual({ [parsed.players[0].commanders[0].id]: 21 })
    expect(parsed.players[0].commanders[0].tax).toBe(2)
  })
  it('preserves two missing-art tax slots and ambiguous opponent aggregates', () => {
    const state = legacy()
    state.players[0].commanders = []
    state.players[0].commanderTax = [4, 8]
    const parsed = parseSavedState(JSON.stringify(state))!
    expect(parsed.players[0].commanders.map(commander => commander.tax)).toEqual([4, 8])
    expect(parsed.players[1].commanderDamage).toEqual({})
    expect(parsed.players[1].legacyCommanderDamage).toEqual({ 0: 21 })
  })
  it('keeps invalid art in its original slot', () => {
    const state = legacy()
    state.players[0].commanders = [{ ...art, imageUrl: 'https://example.com/tracker' }, art]
    state.players[0].commanderTax = [2, 6]
    const parsed = parseSavedState(JSON.stringify(state))!
    expect(parsed.players[0].commanders.map(commander => [commander.art?.name ?? null, commander.tax]))
      .toEqual([[null, 2], ['Commander', 6]])
  })
  it('migrates unversioned data with deterministic identity', () => {
    const state: Record<string, unknown> = legacy()
    delete state.version
    expect(parseSavedState(JSON.stringify(state))).toEqual(parseSavedState(JSON.stringify(state)))
    expect(parseSavedState(JSON.stringify(state))?.gameId).toBeTruthy()
  })
  it('preserves legitimate domain extremes and normalizes legacy presentation', () => {
    const state = legacy()
    state.startingLife = 9999
    state.players[0].life = -9999
    state.players[0].poison = 9999
    state.players[0].commanderTax = [9999, 9998]
    state.players[1].commanderDamage = { 0: 9999 }
    const parsed = parseSavedState(JSON.stringify(state))!
    expect(parsed).toMatchObject({ startingLife: 9999, players: [
      { life: -9999, poison: 9999 }, { legacyCommanderDamage: { 0: 9999 } },
    ] })
    expect(parsed.players[0].commanders.map(commander => commander.tax)).toEqual([9999, 9998])
    state.players[0].name = ` ${'A'.repeat(80)} `
    state.players[0].color = 'transparent'
    state.monarchId = 9
    const safe = parseSavedState(JSON.stringify(state))!
    expect(safe.players[0]).toMatchObject({ life: -9999, poison: 9999, color: '#b91c1c' })
    expect(safe.players[0].name).toHaveLength(40)
    expect(safe.monarchId).toBeNull()
  })
  it.each([
    ['duplicate player', (s: ReturnType<typeof current>) => { s.players[1].id = 0 }],
    ['duplicate commander', (s: ReturnType<typeof current>) => { s.players[1].commanders[0].id = s.players[0].commanders[0].id }],
    ['missing primary slot', (s: ReturnType<typeof current>) => { s.players[0].commanders[0].id = 'test-game:p0:c1' }],
    ['reversed slots', (s: ReturnType<typeof current>) => {
      const first = s.players[0].commanders[0]
      s.players[0].commanders = [{ ...first, id: 'test-game:p0:c1' }, first]
    }],
    ['wrong owner', (s: ReturnType<typeof current>) => { s.players[0].commanders[0].ownerId = 1 }],
    ['unknown controller', (s: ReturnType<typeof current>) => { s.players[0].commanders[0].controllerId = 8 }],
    ['invalid life', (s: ReturnType<typeof current>) => { s.players[0].life = -10000 }],
    ['fractional poison', (s: ReturnType<typeof current>) => { s.players[0].poison = 0.1 }],
    ['negative tax', (s: ReturnType<typeof current>) => { s.players[0].commanders[0].tax = -1 }],
    ['invalid damage', (s: ReturnType<typeof current>) => { s.players[1].commanderDamage['test-game:p0:c0'] = 10000 }],
    ['unknown source', (s: ReturnType<typeof current>) => { s.players[1].commanderDamage = { unknown: 4 } }],
    ['invalid aggregate', (s: ReturnType<typeof current>) => { s.players[1].legacyCommanderDamage[0] = -1 }],
    ['unknown holder', (s: ReturnType<typeof current>) => { s.monarchId = 9 }],
    ['empty identity', (s: ReturnType<typeof current>) => { s.gameId = '' }],
    ['invalid starting life', (s: ReturnType<typeof current>) => { s.startingLife = 0 }],
  ])('rejects v2 %s', (_label, mutate) => {
    const state = current()
    mutate(state)
    expect(parseSavedState(JSON.stringify(state))).toBeNull()
  })
  it('rejects duplicate legacy identities rather than reassigning damage', () => {
    const state = legacy()
    state.players[1].id = 0
    expect(parseSavedState(JSON.stringify(state))).toBeNull()
  })
  it('does not silently discard inconsistent legacy tax data or impossible v2 aggregates', () => {
    const old = legacy()
    expect(parseSavedState(JSON.stringify({ ...old, players: [{ ...old.players[0], commanderTax: 6 }, old.players[1]] }))).toBeNull()
    const saved = current()
    saved.players[0].legacyCommanderDamage[1] = 15
    expect(parseSavedState(JSON.stringify(saved))).toBeNull()
  })
  it.each([10000, -10000, 10.9])('rejects legacy life %s without changing the raw key', value => {
    const state = legacy()
    state.players[0].life = value
    const raw = JSON.stringify(state)
    const storage = { getItem: () => raw, setItem: vi.fn() }
    expect(loadSavedStateResult(storage).status).toBe('invalid')
    expect(storage.setItem).not.toHaveBeenCalled()
    expect(storage.getItem()).toBe(raw)
  })
  it.each(['poison', 'tax', 'damage', 'startingLife'])('rejects invalid legacy %s', field => {
    for (const value of [-1, 10000, 0.5]) {
      const state = legacy()
      if (field === 'poison') state.players[0].poison = value
      if (field === 'tax') state.players[0].commanderTax = [value]
      if (field === 'damage') state.players[0].commanderDamage = { 1: value }
      if (field === 'startingLife') state.startingLife = value
      expect(parseSavedState(JSON.stringify(state))).toBeNull()
    }
  })
  it('allows damage from an owned commander because another player may control it', () => {
    const state = current()
    state.players[0].commanders[0].controllerId = 1
    state.players[0].commanderDamage = { 'test-game:p0:c0': 4 }
    expect(parseSavedState(JSON.stringify(state))?.players[0].commanderDamage).toEqual({ 'test-game:p0:c0': 4 })
  })
  it('rejects malformed, future, oversized and impossible player counts', () => {
    for (const raw of [null, '{bad', '[]', JSON.stringify({ ...current(), version: 99 }),
      JSON.stringify({ ...current(), players: [] }), ' '.repeat(MAX_SAVED_BYTES + 1)]) {
      expect(parseSavedState(raw)).toBeNull()
    }
  })
})
describe('storage wrappers', () => {
  it('guards browser storage acquisition inside try', () => {
    vi.stubGlobal('localStorage', undefined)
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked') } })
    expect(loadSavedState()).toBeNull()
    expect(loadSavedPod()).toBeNull()
    expect(loadSavedStateResult().status).toBe('unavailable')
    expect(loadSavedPodResult().status).toBe('unavailable')
    expect(saveSavedState(parseSavedState(JSON.stringify(current()))!)).toBe(false)
    expect(saveSavedPod({ players: [], startingLife: 40 })).toBe(false)
    expect(clearSavedState()).toBe(false)
  })
  it('distinguishes missing, invalid, migrated, loaded and unavailable', () => {
    const reader = (raw: string | null) => ({ getItem: () => raw })
    expect(loadSavedStateResult(reader(null)).status).toBe('missing')
    expect(loadSavedStateResult(reader('{bad')).status).toBe('invalid')
    expect(loadSavedStateResult(reader(JSON.stringify(legacy()))).status).toBe('migrated')
    expect(loadSavedStateResult(reader(JSON.stringify(current()))).status).toBe('loaded')
    expect(loadSavedStateResult(reader(JSON.stringify({ ...current(), version: 99 }))).status).toBe('unsupported')
    expect(loadSavedStateResult({ getItem() { throw new Error('blocked') } }).status).toBe('unavailable')
  })
  it('reports quota/remove errors and validates injected writes', () => {
    const state = parseSavedState(JSON.stringify(current()))!
    const storage = { setItem: vi.fn(), removeItem: vi.fn() }
    expect(saveSavedState(state, storage)).toBe(true)
    expect(storage.setItem.mock.calls[0][0]).toBe(STORAGE_KEY)
    expect(parseSavedState(storage.setItem.mock.calls[0][1])).toEqual(state)
    expect(saveSavedState({ ...state, startingLife: 0 }, storage)).toBe(false)
    expect(clearSavedState(storage)).toBe(true)
    storage.setItem.mockImplementation(() => { throw new Error('quota') })
    storage.removeItem.mockImplementation(() => { throw new Error('blocked') })
    expect(saveSavedState(state, storage)).toBe(false)
    expect(clearSavedState(storage)).toBe(false)
  })
})
describe('pod codecs', () => {
  it('migrates v1 and validates v2 numbers without game counters', () => {
    const players = legacy().players.map(({ name, color, commanders }) => ({ name, color, commanders }))
    expect(POD_STORAGE_VERSION).toBe(3)
    expect(parseSavedPod(JSON.stringify({ version: 1, players, startingLife: -20 }))).toBeNull()
    expect(parseSavedPod(JSON.stringify({ version: 2, players, startingLife: -20 }))).toBeNull()
    expect(loadSavedPodResult({ getItem: () => JSON.stringify({ version: 1, players, startingLife: 40 }) }).status).toBe('migrated')
    expect(parseSavedPod(JSON.stringify({ version: 99, players, startingLife: 40 }))).toBeNull()
    const pod = { players, startingLife: 37 }
    const storage = { setItem: vi.fn() }
    expect(saveSavedPod(pod, storage)).toBe(true)
    expect(parseSavedPod(storage.setItem.mock.calls[0][1])).toEqual(pod)
    storage.setItem.mockImplementation(() => { throw new Error('quota') })
    expect(saveSavedPod(pod, storage)).toBe(false)
    expect(loadSavedPodResult({ getItem() { throw new Error('blocked') } }).status).toBe('unavailable')
  })
})
