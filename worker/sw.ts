declare const self: ServiceWorkerGlobalScope

// The build prepends these values to the compiled classic worker.
interface ShellEntry {
  path: string
  sha256: string
}
declare const RELEASE_ID: string
declare const SHELL_MANIFEST: ShellEntry[]

const CACHE_PREFIX = 'forty-life-shell-'
const CACHE_NAME = `${CACHE_PREFIX}${RELEASE_ID}`
const COMPLETE_KEY = '/__forty_life_release__'
const releaseManifests = new Map([[RELEASE_ID, SHELL_MANIFEST]])
const clientReleases = new Map<string, string>()

function isShellEntry(entry: unknown): entry is ShellEntry {
  return typeof entry === 'object' && entry !== null &&
    'path' in entry && typeof entry.path === 'string' &&
    /^\/(?:manifest\.webmanifest|(?:assets|icons)\/[\w./-]+)?$/.test(entry.path) &&
    !entry.path.includes('..') &&
    'sha256' in entry && typeof entry.sha256 === 'string' && /^[a-f0-9]{64}$/.test(entry.sha256)
}

async function loadCompleteReleases() {
  const names = await caches.keys().catch(() => [])
  for (const name of names) {
    if (!name.startsWith(CACHE_PREFIX) || name === CACHE_NAME) continue
    try {
      const cache = await caches.open(name)
      const marker = await cache.match(COMPLETE_KEY)
      if (!marker) continue
      const { release, manifest }: { release: unknown; manifest: unknown } = await marker.json()
      if (typeof release !== 'string' || name !== CACHE_PREFIX + release) continue
      if (Array.isArray(manifest) && manifest.every(isShellEntry)) releaseManifests.set(release, manifest)
    } catch {
      // A corrupt older marker must not disable the installed shell.
    }
  }
}

let manifestsLoaded = false
const ready = loadCompleteReleases().then(() => { manifestsLoaded = true })

async function precacheAppShell() {
  await ready
  if (!SHELL_MANIFEST.length || !SHELL_MANIFEST.some(entry => entry.path === '/')) {
    throw new Error('Missing production shell manifest')
  }
  let cache = await caches.open(CACHE_NAME)
  if (await cache.match(COMPLETE_KEY)) {
    let complete = true
    for (const { path } of SHELL_MANIFEST) {
      if (!(await cache.match(path, { ignoreVary: true }))) { complete = false; break }
    }
    if (complete) return
    await caches.delete(CACHE_NAME)
    cache = await caches.open(CACHE_NAME)
  }
  try {
    // No cache is eligible for serving or retention until every verified write completes.
    for (const { path, sha256 } of SHELL_MANIFEST) {
      const response = await fetch(path, { cache: 'reload', redirect: 'error' })
      if (!response.ok) throw new Error(`Unable to cache ${path}`)
      const copy = response.clone()
      const hash = await crypto.subtle.digest('SHA-256', await copy.arrayBuffer())
      const actual = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
      if (actual !== sha256) throw new Error(`Release integrity mismatch: ${path}`)
      await cache.put(path, response)
    }
    await cache.put(COMPLETE_KEY, new Response(JSON.stringify({ release: RELEASE_ID, manifest: SHELL_MANIFEST })))
  } catch (error) {
    await caches.delete(CACHE_NAME)
    throw error
  }
}

async function cleanAppCaches() {
  await ready
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const active = new Set(clients.map(client => clientReleases.get(client.id)))
  const names = (await caches.keys()).filter(name => name.startsWith(CACHE_PREFIX))
  const previous = names.filter(name => name !== CACHE_NAME && releaseManifests.has(name.slice(CACHE_PREFIX.length)))
  // A newly opened or suspended tab may not have reported its release yet.
  for (const name of names) {
    const release = name.slice(CACHE_PREFIX.length)
    if (name === CACHE_NAME || name === previous.at(-1) || active.has(release)) continue
    await caches.delete(name)
    releaseManifests.delete(release)
  }
}

self.addEventListener('install', event => {
  event.waitUntil(precacheAppShell().then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  event.waitUntil(cleanAppCaches().catch(() => {}).then(() => self.clients.claim()))
})

self.addEventListener('message', event => {
  const { source } = event
  if (!source || !('id' in source) || !source.id) return
  const data: unknown = event.data
  if (!data || typeof data !== 'object' || !('type' in data) || data.type !== 'FORTY_LIFE_RELEASE') return
  if (!('release' in data) || typeof data.release !== 'string') return
  const { release } = data
  event.waitUntil(ready.then(() => {
    if (releaseManifests.has(release)) clientReleases.set(source.id, release)
  }))
})

async function cachedShell(path: string, clientId: string, navigation: boolean) {
  await ready
  const preferred = navigation ? RELEASE_ID : clientReleases.get(clientId) ?? RELEASE_ID
  const releases = [preferred, ...releaseManifests.keys()].filter((release, index, all) => all.indexOf(release) === index)
  for (const release of releases) {
    if (!releaseManifests.get(release)?.some(entry => entry.path === path)) continue
    try {
      const cache = await caches.open(`${CACHE_PREFIX}${release}`)
      if (!(await cache.match(COMPLETE_KEY))) continue
      const response = await cache.match(path, { ignoreVary: true })
      if (response) return response
    } catch {
      // Cache access can be revoked after activation. Never persist the fallback.
    }
    break
  }
  return fetch(path)
}

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.search) return
  // A restarted worker must discover retained hashed chunks before deciding to pass through.
  if (!manifestsLoaded && url.pathname.startsWith('/assets/')) {
    event.respondWith(ready.then(() => {
      const known = [...releaseManifests.values()].some(manifest => manifest.some(entry => entry.path === url.pathname))
      return known ? cachedShell(url.pathname, event.clientId, false) : fetch(request)
    }))
    return
  }
  const isAppShellAsset = [...releaseManifests.values()].some(manifest => manifest.some(entry => entry.path === url.pathname))
  if (!isAppShellAsset) return
  event.respondWith(cachedShell(url.pathname, event.clientId, request.mode === 'navigate'))
})
