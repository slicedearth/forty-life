import { describe, expect, it } from 'vitest'
import { addCommanderSlot, appendHistory, applyCommanderDamageDelta, applyCommanderTaxDelta, applyLifeDelta, createPlayers, isPlayerLethal, resolveLegacyDamage, resetPlayers, setCommanderController, undoHistoryEntry, updatePlayerCommanders } from './game'

const art = { name: 'Same commander', imageUrl: 'https://cards.scryfall.io/art_crop/front/a/b/test.jpg', partnerMode: 'partner' as const, partnerWithName: null }
const configs = [{ name: 'Alice', color: '#b91c1c', commanders: [art, art] }, { name: 'Bob', color: '#c2410c', commanders: [] }]

describe('commander identity regressions', () => {
  it('does not combine partner damage and retains separate same-name identities', () => {
    let players = createPlayers(configs, 40, 'fixture')
    const [a, b] = players[0].commanders
    expect(a.id).not.toBe(b.id)
    players = applyCommanderDamageDelta(players, 1, a.id, 11).players
    players = applyCommanderDamageDelta(players, 1, b.id, 10).players
    expect(isPlayerLethal(players[1])).toBe(false)
    players = applyCommanderDamageDelta(players, 1, a.id, 10).players
    expect(isPlayerLethal(players[1])).toBe(true)
    expect(players[1].life).toBe(40)
    expect(players[0].commanderDamage).toEqual({})
  })

  it('keeps tax and undo bound to identity through art removal and replacement', () => {
    let players = createPlayers(configs, 40, 'fixture')
    const secondary = players[0].commanders[1].id
    players = applyCommanderTaxDelta(players, 0, secondary, 6).players
    players = updatePlayerCommanders(players, 0, [], 'fixture')
    expect(players[0].commanders[1]).toMatchObject({ id: secondary, art: null, tax: 6 })
    players = updatePlayerCommanders(players, 0, [art, art], 'fixture')
    expect(players[0].commanders[1].tax).toBe(6)
    const entry = { type: 'commanderTax' as const, playerId: 0, commanderId: secondary, delta: 2 }
    players = applyCommanderTaxDelta(players, 0, secondary, 2).players
    expect(undoHistoryEntry(players, entry)[0].commanders[1].tax).toBe(6)
  })

  it('supports signed bounded life and records the actual applied delta', () => {
    const players = createPlayers(configs, 9999, 'fixture')
    expect(applyLifeDelta(players, 0, 5).appliedDelta).toBe(0)
    expect(applyLifeDelta(players, 0, -20000).players[0].life).toBe(-9999)
    expect(applyLifeDelta(players, 0, 0.5).appliedDelta).toBe(0)
  })

  it('tracks either partner, own commanders under another controller and each recipient independently', () => {
    let players = createPlayers(configs, 40, 'fixture')
    const second = players[0].commanders[1].id
    players = setCommanderController(players, second, 1)
    players = applyCommanderDamageDelta(players, 0, second, 21).players
    players = applyCommanderDamageDelta(players, 1, second, 10).players
    expect(isPlayerLethal(players[0])).toBe(true)
    expect(isPlayerLethal(players[1])).toBe(false)
    const changed = setCommanderController(players, second, 0)
    expect(changed[0].commanderDamage[second]).toBe(21)
    expect(undoHistoryEntry(changed, { type: 'commanderDamage', playerId: 0, commanderId: second, delta: 21 })[0].commanderDamage[second]).toBe(0)
    expect(resetPlayers(players, 40)[0].commanders[1]).toMatchObject({ id: second, controllerId: 0, tax: 0 })
  })

  it('never undoes tax into a missing identity or creates phantom history', () => {
    let players = createPlayers(configs, 40, 'fixture')
    const id = players[0].commanders[1].id
    players = applyCommanderTaxDelta(players, 0, id, 2).players
    players = applyCommanderTaxDelta(players, 0, id, -2).players
    players = updatePlayerCommanders(players, 0, [art], 'fixture')
    const undo = undoHistoryEntry(players, { type: 'commanderTax', playerId: 0, commanderId: id, delta: -2 })
    expect(undo[0].commanders[1]).toMatchObject({ id, art: null, tax: 2 })
    const laterGame = createPlayers(configs, 40, 'later')
    expect(undoHistoryEntry(laterGame, { type: 'commanderTax', playerId: 0, commanderId: id, delta: -2 })).toBe(laterGame)
    expect(appendHistory([], { type: 'life', playerId: 0, delta: 0 })).toEqual([])
    expect(applyCommanderDamageDelta(players, 0, 'missing', 1).appliedDelta).toBe(0)
    expect(applyCommanderTaxDelta(players, 1, id, 2).appliedDelta).toBe(0)
  })

  it('adds an unnamed secondary slot without replacing primary identity', () => {
    const players = createPlayers(configs.map(c => ({ ...c, commanders: [] })), 40, 'fixture')
    const added = addCommanderSlot(players, 0, 'fixture')
    expect(added[0].commanders[0]).toEqual(players[0].commanders[0])
    expect(added[0].commanders[1]).toMatchObject({ id: 'fixture:p0:c1', art: null, tax: 0 })
    expect(addCommanderSlot(added, 0, 'fixture')[0].commanders).toHaveLength(2)
    expect(setCommanderController(added, 'fixture:p0:c1', 9)).toBe(added)
  })

  it('requires an exact explicit legacy allocation and retains invalid allocations', () => {
    const players = createPlayers(configs, 40, 'fixture')
    players[1].legacyCommanderDamage[0] = 21
    const [a, b] = players[0].commanders
    expect(isPlayerLethal(players[1])).toBe(false)
    expect(resolveLegacyDamage(players, 1, 0, { [a.id]: 11, [b.id]: 9 })).toBe(players)
    expect(resolveLegacyDamage(players, 1, 0, { [a.id]: -1, [b.id]: 22 })).toBe(players)
    expect(resolveLegacyDamage(players, 1, 0, { [a.id]: 21 })).toBe(players)
    const resolved = resolveLegacyDamage(players, 1, 0, { [a.id]: 11, [b.id]: 10 })
    expect(resolved[1].legacyCommanderDamage).toEqual({})
    expect(resolved[1].commanderDamage).toEqual({ [a.id]: 11, [b.id]: 10 })
    expect(isPlayerLethal(resolved[1])).toBe(false)
    expect(resolveLegacyDamage(resolved, 1, 0, { [a.id]: 11, [b.id]: 10 })).toBe(resolved)
  })
})
