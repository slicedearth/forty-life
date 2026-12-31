import { createHash, webcrypto } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { compileWorker } from '../vite.config.js'

const origin = 'https://local.test'
const renderWorker = await compileWorker()
const digest = (body: string) => createHash('sha256').update(body).digest('hex')
const fixtures = (release: string) => new Map([
  ['/', `<html><script src="/assets/${release}.js"></script></html>`],
  [`/assets/${release}.js`, `main-${release}`],
  [`/assets/${release}-lazy.js`, `lazy-${release}`],
  ['/manifest.webmanifest', `manifest-${release}`],
  ['/icons/icon.svg', `svg-${release}`],
  ['/icons/icon-192.png', `192-${release}`],
  ['/icons/icon-512.png', `512-${release}`],
  ['/icons/apple-touch-icon.png', `apple-${release}`],
])

function releaseWorker(release: string, files: Map<string, string>) {
  const manifest = [...files].map(([path, body]) => ({ path, sha256: digest(body) }))
  return renderWorker(release, manifest)
}

class MemoryCache {
  entries = new Map<string, Response>()
  key(request: Request | string) {
    return new URL(typeof request === 'string' ? request : request.url, origin).href
  }
  async match(request: Request | string) {
    return this.entries.get(this.key(request))?.clone()
  }
  async put(request: Request | string, response: Response) {
    this.entries.set(this.key(request), response.clone())
    await response.arrayBuffer()
  }
}

function storage() {
  const stores = new Map<string, MemoryCache>()
  return {
    stores,
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new MemoryCache())
      return stores.get(name)!
    },
    async keys() { return [...stores.keys()] },
    async delete(name: string) { return stores.delete(name) },
    async match(request: Request | string) {
      for (const cache of stores.values()) {
        const response = await cache.match(request)
        if (response) return response
      }
    },
  }
}

function harness(release = 'a', caches = storage()) {
  const files = fixtures(release)
  const listeners = new Map<string, (event: Record<string, unknown>) => void>()
  const network: string[] = []
  const lateClones: boolean[] = []
  const liveClients: { id: string }[] = []
  let online = true
  let skips = 0
  let claims = 0
  const fetch = async (request: Request | string) => {
    const path = new URL(typeof request === 'string' ? request : request.url, origin).pathname
    network.push(path)
    if (!online) throw new Error('offline')
    const body = files.get(path)
    const response = new Response(body ?? 'missing', {
      status: body === undefined ? 404 : 200,
      headers: { 'content-type': path === '/' ? 'text/html' : 'application/octet-stream' },
    })
    const clone = response.clone.bind(response)
    response.clone = () => {
      lateClones.push(response.bodyUsed)
      return response.bodyUsed ? Response.error() : clone()
    }
    return response
  }
  // Cache.addAll is atomic, matching the browser API rather than a partial-write mock.
  const workerCaches = {
    ...caches,
    async open(name: string) {
      const cache = await caches.open(name)
      return Object.assign(cache, {
        async addAll(paths: string[]) {
          const responses = await Promise.all(paths.map(path => fetch(path)))
          if (responses.some(response => !response.ok)) throw new Error('missing asset')
          await Promise.all(paths.map((path, i) => cache.put(path, responses[i]!)))
        },
      })
    },
  }
  runInNewContext(releaseWorker(release, files), {
    caches: workerCaches, fetch, URL, Request, Response, crypto: webcrypto,
    self: {
      location: { origin },
      addEventListener: (type: string, listener: (event: Record<string, unknown>) => void) => listeners.set(type, listener),
      skipWaiting: async () => { skips++ },
      clients: { claim: async () => { claims++ }, matchAll: async () => liveClients },
    },
  })
  function dispatch(type: string, data: Record<string, unknown> = {}) {
    const tasks: Promise<unknown>[] = []
    let response: Promise<Response> | undefined
    listeners.get(type)?.({
      ...data,
      waitUntil: (task: Promise<unknown>) => tasks.push(task),
      respondWith: (task: Promise<Response>) => { response = Promise.resolve(task) },
    })
    return { response, done: () => Promise.all(tasks), tasks }
  }
  function request(path: string, mode = 'same-origin', clientId = '') {
    return dispatch('fetch', {
      request: { url: new URL(path, origin).href, method: 'GET', mode }, clientId,
    })
  }
  return {
    caches, files, network, lateClones, liveClients, dispatch, request,
    offline: () => { online = false },
    get skips() { return skips }, get claims() { return claims },
  }
}

describe('atomic offline release lifecycle', () => {
  it('changes the built worker when only a hashed shell asset changes', () => {
    expect(releaseWorker('a', fixtures('a'))).not.toBe(releaseWorker('b', fixtures('b')))
  })

  it('precaches the full manifest, including chunks not linked from HTML', async () => {
    const worker = harness()
    await worker.dispatch('install').done()
    worker.offline()
    expect(await (await worker.request('/assets/a-lazy.js').response)!.text()).toBe('lazy-a')
    expect(worker.skips).toBe(1)
  })

  it('keeps complete A when B fails partway through installation', async () => {
    const caches = storage()
    const a = harness('a', caches)
    await a.dispatch('install').done()
    const b = harness('b', caches)
    b.files.delete('/assets/b.js')
    await expect(b.dispatch('install').done()).rejects.toThrow()
    expect(b.skips).toBe(0)
    a.offline()
    expect(await (await a.request('/', 'navigate').response)!.text()).toContain('/assets/a.js')
    expect(await caches.keys()).toEqual(['forty-life-shell-a'])
  })

  it('rejects a successful HTTP response whose bytes belong to another release', async () => {
    const worker = harness()
    worker.files.set('/assets/a.js', 'wrong-release')
    await expect(worker.dispatch('install').done()).rejects.toThrow()
    expect(await worker.caches.keys()).toEqual([])
    expect(worker.skips).toBe(0)
  })

  it('keeps navigation on the installed release when newer HTML is online', async () => {
    const worker = harness()
    await worker.dispatch('install').done()
    worker.files.set('/', fixtures('b').get('/')!)
    const event = worker.request('/', 'navigate')
    expect(await (await event.response)!.text()).toContain('/assets/a.js')
    await event.done()
    worker.offline()
    expect(await (await worker.request('/', 'navigate').response)!.text()).toContain('/assets/a.js')
  })

  it('does not clone navigation responses after their bodies have been consumed', async () => {
    const worker = harness()
    await worker.dispatch('install').done()
    worker.lateClones.length = 0
    const originalOpen = worker.caches.open.bind(worker.caches)
    let unblock!: () => void
    const blocked = new Promise<void>(resolve => { unblock = resolve })
    worker.caches.open = async name => { await blocked; return originalOpen(name) }
    const event = worker.request('/', 'navigate')
    // The old worker's detached write resumes only after the browser consumes HTML.
    const consumed = event.response!.then(response => response.text())
    await new Promise(resolve => setTimeout(resolve, 0))
    unblock()
    await consumed
    await event.done()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(worker.lateClones).not.toContain(true)
  })

  it('extends installation lifetime until every cache write has finished', async () => {
    const worker = harness()
    const originalOpen = worker.caches.open.bind(worker.caches)
    let unblock!: () => void
    const blocked = new Promise<void>(resolve => { unblock = resolve })
    worker.caches.open = async name => {
      const cache = await originalOpen(name)
      const put = cache.put.bind(cache)
      cache.put = async (request, response) => { await blocked; await put(request, response) }
      return cache
    }
    const event = worker.dispatch('install')
    expect(event.tasks).toHaveLength(1)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(worker.skips).toBe(0)
    unblock()
    await event.done()
    expect(worker.skips).toBe(1)
  })

  it('only handles known, exact same-origin shell URLs', async () => {
    const worker = harness()
    await worker.dispatch('install').done()
    for (const path of ['/assets/unlisted.js', '/assets/a.js?x=1', '/api/private', 'https://other.test/assets/a.js']) {
      expect(worker.request(path).response).toBeUndefined()
    }
    expect(worker.dispatch('fetch', { request: { url: `${origin}/`, method: 'POST' } }).response).toBeUndefined()
  })

  it('does not read a matching asset from an unrelated cache', async () => {
    const worker = harness()
    const other = await worker.caches.open('another-app')
    await other.put('/assets/a.js', new Response('foreign'))
    await worker.dispatch('install').done()
    worker.offline()
    expect(await (await worker.request('/assets/a.js').response)!.text()).toBe('main-a')
  })

  it('preserves an old tab release while activating B, without deleting foreign caches', async () => {
    const caches = storage()
    const a = harness('a', caches)
    await a.dispatch('install').done()
    await caches.open('other-app')
    const b = harness('b', caches)
    b.liveClients.push({ id: 'old-tab' })
    await b.dispatch('install').done()
    await b.dispatch('activate').done()
    await b.dispatch('message', { data: { type: 'FORTY_LIFE_RELEASE', release: 'a' }, source: { id: 'old-tab' } }).done()
    b.offline()
    expect(await (await b.request('/assets/a-lazy.js', 'same-origin', 'old-tab').response)!.text()).toBe('lazy-a')
    expect(await (await b.request('/manifest.webmanifest', 'same-origin', 'old-tab').response)!.text()).toBe('manifest-a')
    expect(await caches.keys()).toContain('other-app')
    expect(b.claims).toBe(1)
  })

  it('bounds retained app releases and removes legacy app caches', async () => {
    const caches = storage()
    await caches.open('forty-life-shell-v2')
    for (const release of ['a', 'b', 'c', 'd']) {
      const worker = harness(release, caches)
      await worker.dispatch('install').done()
      await worker.dispatch('activate').done()
    }
    expect(await caches.keys()).toEqual(['forty-life-shell-c', 'forty-life-shell-d'])
  })

  it('keeps a reported live tab release plus the newest previous release for unreported tabs', async () => {
    const caches = storage()
    for (const release of ['a', 'b']) {
      const worker = harness(release, caches)
      await worker.dispatch('install').done()
      await worker.dispatch('activate').done()
    }
    const c = harness('c', caches)
    c.liveClients.push({ id: 'old-tab' })
    await c.dispatch('install').done()
    await c.dispatch('message', { data: { type: 'FORTY_LIFE_RELEASE', release: 'a' }, source: { id: 'old-tab' } }).done()
    await c.dispatch('activate').done()
    expect(await caches.keys()).toEqual(['forty-life-shell-a', 'forty-life-shell-b', 'forty-life-shell-c'])
  })

  it('keeps both live A and B tabs when C activates', async () => {
    const caches = storage()
    for (const release of ['a', 'b']) await harness(release, caches).dispatch('install').done()
    const c = harness('c', caches)
    c.liveClients.push({ id: 'tab-a' }, { id: 'tab-b' })
    await c.dispatch('install').done()
    for (const release of ['a', 'b']) {
      await c.dispatch('message', { data: { type: 'FORTY_LIFE_RELEASE', release }, source: { id: `tab-${release}` } }).done()
    }
    await c.dispatch('activate').done()
    c.offline()
    expect(await caches.keys()).toEqual(['forty-life-shell-a', 'forty-life-shell-b', 'forty-life-shell-c'])
    for (const release of ['a', 'b']) {
      expect(await (await c.request(`/assets/${release}-lazy.js`, 'same-origin', `tab-${release}`).response)!.text()).toBe(`lazy-${release}`)
      expect(await (await c.request('/manifest.webmanifest', 'same-origin', `tab-${release}`).response)!.text()).toBe(`manifest-${release}`)
    }
  })

  it('does not retain reports from closed tabs and remains bounded by live windows plus fallback', async () => {
    const caches = storage()
    for (const release of ['a', 'b', 'c']) await harness(release, caches).dispatch('install').done()
    const d = harness('d', caches)
    await d.dispatch('install').done()
    await d.dispatch('message', { data: { type: 'FORTY_LIFE_RELEASE', release: 'a' }, source: { id: 'closed-tab' } }).done()
    await d.dispatch('activate').done()
    expect(await caches.keys()).toEqual(['forty-life-shell-c', 'forty-life-shell-d'])
  })

  it('ignores release reports without a client ID or a string release', async () => {
    const worker = harness()
    await worker.dispatch('install').done()
    const data = { type: 'FORTY_LIFE_RELEASE', release: 'a' }
    const source = { id: 'tab' }
    for (const message of [
      { data, source: null },
      { data, source: {} },
      { data: null, source },
      { data: { ...data, release: 1 }, source },
      { data: { ...data, type: 'OTHER' }, source },
    ]) {
      expect(worker.dispatch('message', message).tasks).toHaveLength(0)
    }
  })

  it.each([
    '{broken',
    JSON.stringify({ release: 'broken', manifest: [null] }),
    JSON.stringify({ release: 'broken', manifest: [{ path: '/assets/broken.js', sha256: [digest('bad')] }] }),
  ])('skips malformed app-owned markers without breaking complete current offline reads (%#)', async marker => {
    const caches = storage()
    const a = harness('a', caches)
    await a.dispatch('install').done()
    const broken = await caches.open('forty-life-shell-broken')
    await broken.put('/__forty_life_release__', new Response(marker))
    const restarted = harness('a', caches)
    restarted.offline()
    expect(await (await restarted.request('/', 'navigate').response)!.text()).toContain('/assets/a.js')
    expect(restarted.request('/assets/broken.js').response).toBeUndefined()
    await restarted.dispatch('activate').done()
    expect(await caches.keys()).toEqual(['forty-life-shell-a'])
  })

  it('contains discovery enumeration failures and still opens a known complete current release', async () => {
    const caches = storage()
    await harness('a', caches).dispatch('install').done()
    caches.keys = async () => { throw new Error('unavailable enumeration') }
    const restarted = harness('a', caches)
    restarted.offline()
    expect(await (await restarted.request('/', 'navigate').response)!.text()).toContain('/assets/a.js')
  })

  it('falls back to the network without writes when cache access is revoked', async () => {
    const worker = harness()
    await worker.dispatch('install').done()
    const cache = await worker.caches.open('forty-life-shell-a')
    cache.match = async () => { throw new Error('denied') }
    cache.put = async () => { throw new Error('unexpected write') }
    expect(await (await worker.request('/', 'navigate').response)!.text()).toContain('/assets/a.js')
    expect(worker.network.at(-1)).toBe('/')
  })

  it('does not reuse an evicted entry just because a release marker is present', async () => {
    const caches = storage()
    await harness('a', caches).dispatch('install').done()
    const cache = await caches.open('forty-life-shell-a')
    cache.entries.delete(cache.key('/assets/a-lazy.js'))
    const reinstall = harness('a', caches)
    await reinstall.dispatch('install').done()
    reinstall.offline()
    expect(await (await reinstall.request('/assets/a-lazy.js').response)!.text()).toBe('lazy-a')
  })

  it('leaves the unverified legacy cache untouched when the first manifest-aware upgrade fails', async () => {
    const caches = storage()
    const legacy = await caches.open('forty-life-shell-v2')
    await legacy.put('/', new Response('legacy-shell'))
    const b = harness('b', caches)
    b.files.delete('/assets/b.js')
    await expect(b.dispatch('install').done()).rejects.toThrow()
    expect(await caches.keys()).toEqual(['forty-life-shell-v2'])
    expect(await (await legacy.match('/'))!.text()).toBe('legacy-shell')
    expect(b.skips).toBe(0)
  })

  it('loads retained hashed chunks before routing the first fetch after a worker restart', async () => {
    const caches = storage()
    for (const release of ['a', 'b']) {
      const worker = harness(release, caches)
      await worker.dispatch('install').done()
      await worker.dispatch('activate').done()
    }
    const restarted = harness('b', caches)
    restarted.offline()
    expect(await (await restarted.request('/assets/a-lazy.js').response)!.text()).toBe('lazy-a')
    expect(restarted.network).toEqual([])
  })

  it('waits for failed cache writes and deletes only the incomplete new release', async () => {
    const caches = storage()
    const a = harness('a', caches)
    await a.dispatch('install').done()
    const b = harness('b', caches)
    const open = caches.open.bind(caches)
    caches.open = async name => {
      const cache = await open(name)
      if (name === 'forty-life-shell-b') cache.put = async () => { throw new Error('quota') }
      return cache
    }
    await expect(b.dispatch('install').done()).rejects.toThrow('quota')
    expect(await caches.keys()).toEqual(['forty-life-shell-a'])
  })
})
