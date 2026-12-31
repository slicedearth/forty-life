import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearScryfallCache,
  fetchCardByExactName,
  searchCommanders,
  searchSecondaryCommander,
  secondaryKindFor,
} from './scryfall'

const card = {
  name: 'Wilson, Refined Grizzly',
  oracle_text: 'Choose a Background',
  type_line: 'Legendary Creature — Bear Warrior',
  image_uris: { art_crop: 'https://cards.scryfall.io/art_crop/front/a/b/wilson.jpg' },
}

describe('Scryfall client', () => {
  beforeEach(() => clearScryfallCache())
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('adds commander legality, validates results, caps output, and caches searches', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [...Array(14)].map((_, index) => ({ ...card, name: `Card ${index}` })) }))
    )
    vi.stubGlobal('fetch', fetchMock)

    const first = await searchCommanders('wilson')
    const second = await searchCommanders('wilson')

    expect(first).toHaveLength(12)
    expect(first[0].partnerMode).toBe('background')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toContain('is%3Acommander%20wilson')
    expect(second).toEqual(first)
  })

  it('filters cards with untrusted artwork URLs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ data: [{ ...card, image_uris: { art_crop: 'https://example.com/card.jpg' } }] }))
      )
    )

    await expect(searchCommanders('wilson')).resolves.toEqual([])
  })

  it('does not retry rate-limit failures', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 429 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(searchCommanders('wilson')).rejects.toThrow('status 429')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('rejects malformed responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: {} }))))

    await expect(searchCommanders('wilson')).rejects.toThrow('invalid search response')
  })

  it('uses the compatible secondary filter', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [card] })))
    vi.stubGlobal('fetch', fetchMock)

    await searchSecondaryCommander('background', 'agent')
    expect(fetchMock.mock.calls[0][0]).toContain('type%3Abackground%20agent')
    expect(secondaryKindFor('background')).toBe('background')
    expect(secondaryKindFor('time-lord-doctor')).toBe('doctors-companion')
    expect(secondaryKindFor('doctors-companion')).toBe('time-lord-doctor')
    expect(secondaryKindFor('partner')).toBe('partner')
    expect(secondaryKindFor('friends-forever')).toBe('friends-forever')
    expect(secondaryKindFor('partner-with')).toBeNull()
  })

  it('treats missing searches as empty results', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })))

    await expect(searchCommanders('missing')).resolves.toEqual([])
    await expect(searchCommanders('   ')).resolves.toEqual([])
  })

  it('handles exact-name misses and valid partner cards', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(card)))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchCardByExactName('Missing')).resolves.toBeNull()
    await expect(fetchCardByExactName('Wilson, Refined Grizzly')).resolves.toMatchObject({
      name: 'Wilson, Refined Grizzly',
      partnerMode: 'background',
    })
  })

  it('rejects malformed exact-name responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ name: 42 }))))

    await expect(fetchCardByExactName('Malformed')).rejects.toThrow('invalid card response')
  })

  const malformedFields = [
    { oracle_text: 42 },
    { type_line: {} },
    { keywords: 'Partner' },
    { keywords: [42] },
    { image_uris: [] },
    { image_uris: { art_crop: 42 } },
    { card_faces: {} },
    { card_faces: [null] },
    { card_faces: [{ oracle_text: 42 }] },
    { card_faces: [{ image_uris: { art_crop: [] } }] },
  ]

  it.each(malformedFields)('skips malformed optional fields without losing valid search rows: %j', async fields => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [{ ...card, name: 'Malformed', ...fields }, card] }))
    ))

    await expect(searchCommanders('mixed')).resolves.toEqual([
      expect.objectContaining({ name: card.name, partnerMode: 'background' }),
    ])
  })

  it.each(malformedFields)('rejects malformed optional exact-name fields: %j', async fields => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...card, ...fields }))))

    await expect(fetchCardByExactName('Malformed')).rejects.toThrow('invalid card response')
  })

  it('normalizes and deduplicates names before they become keyed suggestions', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [
      { ...card, name: `  ${card.name}  ` }, card, { ...card, name: '   ' },
      { ...card, name: 'x'.repeat(201) }, { ...card, name: `${'x'.repeat(200)}y` },
    ] }))))

    const results = await searchCommanders('duplicates')
    expect(results.map(result => result.name)).toEqual([card.name, 'x'.repeat(200)])
  })

  it('accepts validated double-faced artwork and oracle text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      name: 'Double faced',
      card_faces: [{ oracle_text: 'Friends forever', image_uris: card.image_uris }, { oracle_text: '' }],
    }))))

    await expect(fetchCardByExactName('Double faced')).resolves.toMatchObject({ partnerMode: 'friends-forever' })
  })

  it.each(['search', 'exact'] as const)('keeps caller abort connected through %s body parsing', async kind => {
    const controller = new AbortController()
    let fetchSignal: AbortSignal | undefined
    let finishBody!: (value: unknown) => void
    const json = vi.fn(() => new Promise(resolve => { finishBody = resolve }))
    vi.stubGlobal('fetch', vi.fn((_url, options) => {
      fetchSignal = options.signal
      return Promise.resolve({ ok: true, status: 200, json })
    }))

    const pending = kind === 'search'
      ? searchCommanders('abort-body', controller.signal)
      : fetchCardByExactName('abort-body', controller.signal)
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(json).toHaveBeenCalledOnce())
    controller.abort()
    await rejected
    expect(fetchSignal?.aborted).toBe(true)
    finishBody(kind === 'search' ? { data: [card] } : card)

    if (kind === 'search') {
      const nextFetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [card] })))
      vi.stubGlobal('fetch', nextFetch)
      await searchCommanders('abort-body')
      expect(nextFetch).toHaveBeenCalledOnce()
    }
  })

  it.each(['search', 'exact'] as const)('keeps the deadline active through %s body parsing', async kind => {
    vi.useFakeTimers()
    let fetchSignal: AbortSignal | undefined
    let finishBody!: (value: unknown) => void
    const json = vi.fn(() => new Promise(resolve => { finishBody = resolve }))
    vi.stubGlobal('fetch', vi.fn((_url, options) => {
      fetchSignal = options.signal
      return Promise.resolve({ ok: true, status: 200, json })
    }))

    const pending = kind === 'search' ? searchCommanders('timeout-body') : fetchCardByExactName('timeout-body')
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(0)
    expect(json).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(8_000)
    await rejected
    expect(fetchSignal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    finishBody(kind === 'search' ? { data: [card] } : card)
  })

  it('does not serve cached results or fetch for an already aborted signal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [card] })))
    vi.stubGlobal('fetch', fetchMock)
    await searchCommanders('cached')
    const controller = new AbortController()
    controller.abort()

    await expect(searchCommanders('cached', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    await expect(fetchCardByExactName('cancelled', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it.each(['success', 'invalid-json', 'http-error'] as const)('cleans up deadline and caller listeners after %s', async outcome => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener')
    let fetchSignal: AbortSignal | undefined
    vi.stubGlobal('fetch', vi.fn((_url, options) => {
      fetchSignal = options.signal
      return Promise.resolve(new Response(outcome === 'success' ? JSON.stringify({ data: [card] }) : 'not json', {
        status: outcome === 'http-error' ? 503 : 200,
      }))
    }))

    const pending = searchCommanders('cleanup', controller.signal)
    if (outcome === 'success') await expect(pending).resolves.toHaveLength(1)
    else await expect(pending).rejects.toThrow()
    expect(vi.getTimerCount()).toBe(0)
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function))
    controller.abort()
    expect(fetchSignal?.aborted).toBe(false)
  })

  it.each([429, 503])('rejects an exact-name header error %i without parsing its body or retrying', async status => {
    const json = vi.fn(() => new Promise(() => {}))
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status, json })
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchCardByExactName('Pair Target')).rejects.toThrow(`status ${status}`)
    expect(json).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('keeps the search cache bounded at forty entries', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ data: [card] }))))
    vi.stubGlobal('fetch', fetchMock)
    for (let index = 0; index < 40; index++) await searchCommanders(`bounded-${index}`)
    await searchCommanders('bounded-0')
    expect(fetchMock).toHaveBeenCalledTimes(40)
    await searchCommanders('bounded-40')
    await searchCommanders('bounded-0')
    expect(fetchMock).toHaveBeenCalledTimes(42)
    await searchCommanders('bounded-39')
    expect(fetchMock).toHaveBeenCalledTimes(42)
  })
})
