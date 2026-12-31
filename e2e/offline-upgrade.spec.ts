import { expect, test, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { cp, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { finaliseOfflineRelease } from '../vite.config.js'

test.setTimeout(60_000)

async function localReleases() {
  const directory = await mkdtemp(join(tmpdir(), 'forty-life-upgrade-'))
  const releases = []
  for (const label of ['a', 'b']) {
    const out = join(directory, label)
    await cp('dist', out, { recursive: true })
    let html = (await readFile(join(out, 'index.html'), 'utf8')).replace(/<meta name="forty-life-release" content="[^"]+" \/>/, '')
    if (label === 'b') {
      const main = html.match(/src="(\/assets\/[^" ]+\.js)"/)?.[1]
      if (!main) throw new Error('Missing production entry script')
      const contents = `${await readFile(join(out, main.slice(1)), 'utf8')}\n// Local upgrade fixture\n`
      const upgraded = `/assets/index-${createHash('sha256').update(contents).digest('hex').slice(0, 12)}.js`
      await rename(join(out, main.slice(1)), join(out, upgraded.slice(1)))
      await writeFile(join(out, upgraded.slice(1)), contents)
      html = html.replace(main, upgraded)
    }
    const lazy = `/assets/offline-${label}-${createHash('sha256').update(label).digest('hex').slice(0, 8)}.js`
    await writeFile(join(out, lazy.slice(1)), `export default ${JSON.stringify(label)}`)
    const manifest = JSON.parse(await readFile(join(out, 'manifest.webmanifest'), 'utf8'))
    await writeFile(join(out, 'manifest.webmanifest'), JSON.stringify({ ...manifest, releaseFixture: label }))
    await writeFile(join(out, 'index.html'), html)
    releases.push({ out, lazy, ...await finaliseOfflineRelease(out) })
  }
  const [a, b] = releases
  if (!a || !b) throw new Error('Missing release fixtures')
  let current = a
  let incomplete = false
  const server = createServer(async (request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname
    if (incomplete && path === b.lazy) {
      response.writeHead(503).end('Deliberately incomplete local release')
      return
    }
    if (path === '/sw.js') response.setHeader('Service-Worker-Allowed', '/')
    response.setHeader('Cache-Control', path.startsWith('/icons/') ? 'public, max-age=0, must-revalidate' : 'no-cache')
    const type = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : path.endsWith('.webmanifest') ? 'application/manifest+json' : path.endsWith('.svg') ? 'image/svg+xml' : path.endsWith('.png') ? 'image/png' : 'text/html'
    response.setHeader('Content-Type', type)
    try {
      response.end(await readFile(join(current.out, path === '/' ? 'index.html' : path.slice(1))))
    } catch {
      response.writeHead(404).end('Not found')
    }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing local server address')
  return {
    a, b, url: `http://127.0.0.1:${address.port}`,
    upgrade(fail = false) { current = b; incomplete = fail },
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve())
        server.closeAllConnections()
      })
      await rm(directory, { recursive: true, force: true })
    },
  }
}

async function controlled(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) await new Promise<void>(resolve => {
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true })
    })
  })
}

async function update(page: Page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    const completed = new Promise<string>(resolve => {
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing!
        worker.addEventListener('statechange', () => {
          if (worker.state === 'activated' || worker.state === 'redundant') resolve(worker.state)
        })
      }, { once: true })
    })
    await registration.update()
    return completed
  })
}

test('unchanged worker source upgrades complete releases while old tabs retain their shell', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium-only service-worker lifecycle inspection')
  await context.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
  const local = await localReleases()
  try {
    await page.goto(local.url)
    await expect(page.getByRole('heading', { name: 'Set up your game' })).toBeVisible()
    await controlled(page)
    expect(await page.locator('meta[name="forty-life-release"]').getAttribute('content')).toBe(local.a.release)
    await page.getByRole('button', { name: 'Start game' }).click()
    await page.getByRole('button', { name: "Decrease Player 1's life" }).click()
    await page.evaluate(async () => { const cache = await caches.open('unrelated-app'); await cache.put('/sentinel', new Response('keep')) })
    local.upgrade()
    expect(await update(page)).toBe('activated')
    await context.setOffline(true)
    expect(await page.evaluate(async path => (await import(/* @vite-ignore */ path)).default, local.a.lazy)).toBe('a')
    expect(await page.evaluate(async () => (await (await fetch('/manifest.webmanifest')).json()).releaseFixture)).toBe('a')
    const fresh = await context.newPage()
    await fresh.goto(local.url)
    await expect(fresh.locator('[data-player-id="0"] [data-life-total]')).toHaveText('39')
    expect(await fresh.locator('meta[name="forty-life-release"]').getAttribute('content')).toBe(local.b.release)
    expect(await fresh.evaluate(async path => (await import(/* @vite-ignore */ path)).default, local.b.lazy)).toBe('b')
    expect(await fresh.evaluate(() => caches.keys())).toEqual(expect.arrayContaining([
      `forty-life-shell-${local.a.release}`, `forty-life-shell-${local.b.release}`, 'unrelated-app',
    ]))
    await fresh.close()
  } finally {
    await context.setOffline(false)
    await page.close()
    await local.close()
  }
})

test('an incomplete B release leaves complete A usable offline', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium-only service-worker lifecycle inspection')
  await context.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
  const local = await localReleases()
  try {
    await page.goto(local.url)
    await controlled(page)
    local.upgrade(true)
    expect(await update(page)).toBe('redundant')
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Set up your game' })).toBeVisible()
    expect(await page.locator('meta[name="forty-life-release"]').getAttribute('content')).toBe(local.a.release)
    expect(await page.evaluate(async path => (await import(/* @vite-ignore */ path)).default, local.a.lazy)).toBe('a')
    expect(await page.evaluate(() => caches.keys())).toEqual([`forty-life-shell-${local.a.release}`])
  } finally {
    await context.setOffline(false)
    await page.close()
    await local.close()
  }
})
