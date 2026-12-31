import type { CommanderCard, PartnerMode } from './types'
import { normalizeScryfallImageUrl } from './security'

const API_BASE = 'https://api.scryfall.com'
const REQUEST_TIMEOUT_MS = 8_000
const MAX_RESULTS = 12
const MAX_CACHE_ENTRIES = 40
const responseCache = new Map<string, CommanderCard[]>()

interface ScryfallImageUris {
  art_crop?: string
}

interface ScryfallFace {
  oracle_text?: string
  image_uris?: ScryfallImageUris
}

interface ScryfallCard {
  name: string
  type_line?: string
  oracle_text?: string
  keywords?: string[]
  image_uris?: ScryfallImageUris
  card_faces?: ScryfallFace[]
}

function extractImage(card: ScryfallCard): string | null {
  return normalizeScryfallImageUrl(
    card.image_uris?.art_crop ?? card.card_faces?.[0]?.image_uris?.art_crop
  )
}

function extractOracleText(card: ScryfallCard): string {
  if (card.oracle_text) return card.oracle_text
  return card.card_faces?.map(f => f.oracle_text ?? '').join('\n') ?? ''
}

function detectPartnering(card: ScryfallCard): { partnerMode: PartnerMode; partnerWithName: string | null } {
  const text = extractOracleText(card)
  const typeLine = card.type_line ?? ''

  const partnerWithMatch = text.match(/Partner with ([^(]+)\(/)
  if (partnerWithMatch) {
    return { partnerMode: 'partner-with', partnerWithName: partnerWithMatch[1].trim() }
  }
  if (/choose a background/i.test(text)) return { partnerMode: 'background', partnerWithName: null }
  if (/doctor's companion/i.test(text)) return { partnerMode: 'doctors-companion', partnerWithName: null }
  if (typeLine.includes('Time Lord Doctor')) return { partnerMode: 'time-lord-doctor', partnerWithName: null }
  if (/friends forever/i.test(text)) return { partnerMode: 'friends-forever', partnerWithName: null }
  if (card.keywords?.includes('Partner') || /^partner\b/i.test(text)) {
    return { partnerMode: 'partner', partnerWithName: null }
  }
  return { partnerMode: null, partnerWithName: null }
}

function toCommanderCard(card: ScryfallCard): CommanderCard | null {
  const imageUrl = extractImage(card)
  if (!imageUrl || imageUrl.length > 2048 || !card.name.trim()) return null
  const { partnerMode, partnerWithName } = detectPartnering(card)
  return { name: card.name.trim().slice(0, 200), imageUrl, partnerMode, partnerWithName: partnerWithName?.slice(0, 200) ?? null }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string'
}

function isImageUris(value: unknown): value is ScryfallImageUris | undefined {
  return value === undefined || (isRecord(value) && isOptionalString(value.art_crop))
}

function isFace(value: unknown): value is ScryfallFace {
  return isRecord(value) && isOptionalString(value.oracle_text) && isImageUris(value.image_uris)
}

function isKeywords(value: unknown): value is string[] | undefined {
  return value === undefined || (Array.isArray(value) && value.every(keyword => typeof keyword === 'string'))
}

function isFaces(value: unknown): value is ScryfallFace[] | undefined {
  return value === undefined || (Array.isArray(value) && value.every(isFace))
}

function parseCard(value: unknown): ScryfallCard | null {
  if (!isRecord(value) || typeof value.name !== 'string' || !value.name.trim()
    || !isOptionalString(value.type_line) || !isOptionalString(value.oracle_text)
    || !isKeywords(value.keywords) || !isImageUris(value.image_uris) || !isFaces(value.card_faces)) return null
  return {
    name: value.name,
    type_line: value.type_line,
    oracle_text: value.oracle_text,
    keywords: value.keywords,
    image_uris: value.image_uris,
    card_faces: value.card_faces,
  }
}

async function fetchJsonWithTimeout(url: string, signal?: AbortSignal): Promise<{
  status: number
  ok: boolean
  payload: unknown
}> {
  signal?.throwIfAborted()
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(abort, REQUEST_TIMEOUT_MS)
  let rejectAbort!: () => void
  const aborted = new Promise<never>((_, reject) => {
    rejectAbort = () => reject(controller.signal.reason)
    controller.signal.addEventListener('abort', rejectAbort, { once: true })
  })

  try {
    // Retain cancellation through the body read, even if a transport ignores abort.
    return await Promise.race([
      (async () => {
        const res = await fetch(url, { signal: controller.signal })
        controller.signal.throwIfAborted()
        const payload: unknown = res.ok ? await res.json() : null
        controller.signal.throwIfAborted()
        return { status: res.status, ok: res.ok, payload }
      })(),
      aborted,
    ])
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
    controller.signal.removeEventListener('abort', rejectAbort)
  }
}

function cacheResults(key: string, results: CommanderCard[]): void {
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value
    if (oldestKey) responseCache.delete(oldestKey)
  }
  responseCache.set(key, results)
}

async function searchCards(query: string, signal?: AbortSignal): Promise<CommanderCard[]> {
  signal?.throwIfAborted()
  const url = `${API_BASE}/cards/search?q=${encodeURIComponent(query)}&unique=cards&order=name`
  const cached = responseCache.get(url)
  if (cached) return cached

  const res = await fetchJsonWithTimeout(url, signal)
  if (res.status === 404) return []
  if (!res.ok) throw new Error(`Scryfall search failed with status ${res.status}`)
  const payload = res.payload
  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new Error('Scryfall returned an invalid search response')
  }
  const names = new Set<string>()
  const results = payload.data
    .slice(0, MAX_RESULTS)
    .map(parseCard)
    .filter((card): card is ScryfallCard => card !== null)
    .map(toCommanderCard)
    .filter((card): card is CommanderCard => card !== null)
    .filter(card => {
      if (names.has(card.name)) return false
      names.add(card.name)
      return true
    })
  cacheResults(url, results)
  return results
}

export async function searchCommanders(query: string, signal?: AbortSignal): Promise<CommanderCard[]> {
  const trimmed = query.trim()
  return trimmed ? searchCards(`is:commander ${trimmed}`, signal) : []
}

/** What kind of card a player's second commander slot should search for, based on the first commander's ability. */
export type SecondarySearchKind = 'background' | 'time-lord-doctor' | 'doctors-companion' | 'partner' | 'friends-forever'

const SECONDARY_FILTERS: Record<SecondarySearchKind, string> = {
  background: 'type:background',
  'time-lord-doctor': 't:"Time Lord Doctor"',
  'doctors-companion': `o:"Doctor's companion"`,
  partner: 'is:commander keyword:partner',
  'friends-forever': 'is:commander o:"friends forever"',
}

export function secondaryKindFor(partnerMode: PartnerMode): SecondarySearchKind | null {
  switch (partnerMode) {
    case 'background':
      return 'background'
    case 'time-lord-doctor':
      return 'doctors-companion'
    case 'doctors-companion':
      return 'time-lord-doctor'
    case 'partner':
      return 'partner'
    case 'friends-forever':
      return 'friends-forever'
    default:
      return null
  }
}

export async function searchSecondaryCommander(
  kind: SecondarySearchKind,
  query: string,
  signal?: AbortSignal
): Promise<CommanderCard[]> {
  const trimmed = query.trim()
  if (!trimmed) return []
  return searchCards(`${SECONDARY_FILTERS[kind]} ${trimmed}`, signal)
}

export async function fetchCardByExactName(name: string, signal?: AbortSignal): Promise<CommanderCard | null> {
  const res = await fetchJsonWithTimeout(`${API_BASE}/cards/named?exact=${encodeURIComponent(name)}`, signal)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Scryfall card lookup failed with status ${res.status}`)
  const card = parseCard(res.payload)
  if (!card) throw new Error('Scryfall returned an invalid card response')
  return toCommanderCard(card)
}

export function clearScryfallCache(): void {
  responseCache.clear()
}
