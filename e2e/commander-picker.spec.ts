import { expect, test, type Page } from '@playwright/test'
import { openSetup } from './helpers.js'

interface PickerRequest {
  query: string
  exact: string | null
  aborted: boolean
}

declare global {
  interface Window {
    pickerRequests: PickerRequest[]
    releasePickerResponses: (fail?: boolean) => void
    pickerExactStatuses: number[]
  }
}

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  // No external requests, including artwork, are permitted by this local harness.
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue()
    : route.abort())
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window)
    const image_uris = { art_crop: 'https://cards.scryfall.io/art_crop/front/a/b/fixture.jpg' }
    const paired = { name: 'Pair Source', oracle_text: 'Partner with Pair Target (Reminder)', image_uris }
    const target = { name: 'Pair Target', image_uris }
    const solo = { name: 'Solo Art', image_uris }
    const background = { name: 'Background Source', oracle_text: 'Choose a Background', image_uris }
    const pending: ((fail?: boolean) => void)[] = []
    window.pickerRequests = []
    window.pickerExactStatuses = []
    window.releasePickerResponses = fail => pending.splice(0).forEach(resolve => resolve(fail))
    window.fetch = async (input, options) => {
      const url = new URL(String(input), location.href)
      if (url.hostname !== 'api.scryfall.com') return originalFetch(input, options)
      const query = url.searchParams.get('q') ?? ''
      const exact = url.searchParams.get('exact')
      const request = { query, exact, aborted: options?.signal?.aborted ?? false }
      window.pickerRequests.push(request)
      options?.signal?.addEventListener('abort', () => { request.aborted = true }, { once: true })
      const result = query.includes('background-source') ? background : query.includes('pair') ? paired : solo
      const payload = exact ? target : { data: query.includes('empty') ? [] : query.includes('duplicate') ? [solo, solo] : [result] }
      const status = exact ? window.pickerExactStatuses.shift() ?? 200 : 200
      // Deliberately resolve even after abort to exercise generation checks, not just transport cancellation.
      return {
        ok: status === 200,
        status,
        json: () => exact || query.includes('slow-')
          ? new Promise((resolve, reject) => pending.push(fail => fail ? reject(new Error('Delayed failure')) : resolve(payload)))
          : Promise.resolve(payload),
      } as Response
    }
  })
  await openSetup(page)
  await page.getByRole('button', { name: /Edit Player 1,/ }).click()
  await page.clock.install({ time: new Date('2030-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2030-01-02T00:00:00Z'))
})

async function choosePrimary(page: Page, query: string, name: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Search for a commander' }).first().fill(query)
  await page.clock.runFor(300)
  await page.getByRole('button', { name: new RegExp(name) }).click()
}

async function savedCommanders(page: Page): Promise<string[]> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('mtg-life-counter')!).players[0].commanders
    .flatMap((commander: { name?: string; art?: { name: string } | null }) => {
      const name = commander.art?.name ?? commander.name
      return name ? [name] : []
    }))
}

test('a selected primary is published immediately while its pairing suggestion loads', async ({ page }) => {
  await choosePrimary(page, 'pair', 'Pair Source')
  await expect(page.getByText('Loading partner…', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Start game' }).click()
  expect(await savedCommanders(page)).toEqual(['Pair Source'])
})

test('a new primary generation cancels and ignores an older pairing lookup', async ({ page }) => {
  await choosePrimary(page, 'pair', 'Pair Source')
  await choosePrimary(page, 'solo', 'Solo Art')
  await page.evaluate(() => window.releasePickerResponses())
  await expect(page.getByRole('textbox', { name: 'Search for a commander' }).first()).toHaveValue('Solo Art')
  expect(await page.evaluate(() => window.pickerRequests.find(request => request.exact)?.aborted)).toBe(true)
  await page.getByRole('button', { name: 'Start game' }).click()
  expect(await savedCommanders(page)).toEqual(['Solo Art'])
})

test('clearing a primary resets loading and cancels a pending secondary debounce', async ({ page }) => {
  await choosePrimary(page, 'background-source', 'Background Source')
  await page.getByRole('textbox', { name: 'Search background (optional)…' }).fill('slow-secondary')
  await page.getByRole('button', { name: 'Clear commander' }).first().click()
  await page.clock.runFor(500)
  expect(await page.evaluate(() => window.pickerRequests.map(request => request.query))).toEqual([
    'is:commander background-source',
  ])
  await expect(page.getByRole('textbox', { name: 'Search for a commander' }).first()).toHaveValue('')
})

test('clearing a pending pairing leaves both slots idle and allows reselection', async ({ page }) => {
  await choosePrimary(page, 'pair', 'Pair Source')
  await page.getByRole('button', { name: 'Clear commander' }).first().click()
  await page.evaluate(() => window.releasePickerResponses())
  await expect(page.getByText('Loading partner…', { exact: true })).toHaveCount(0)
  await choosePrimary(page, 'pair', 'Pair Source')
  await page.evaluate(() => window.releasePickerResponses())
  await expect(page.getByText('Partners with Pair Target', { exact: true })).toBeVisible()
})

test('replacing a primary cancels an in-flight secondary search and clears its suggestions', async ({ page }) => {
  await choosePrimary(page, 'background-source', 'Background Source')
  await page.getByRole('textbox', { name: 'Search background (optional)…' }).fill('slow-secondary')
  await page.clock.runFor(300)
  await choosePrimary(page, 'solo', 'Solo Art')
  expect(await page.evaluate(() => window.pickerRequests.find(request => request.query.includes('slow-secondary'))?.aborted))
    .toBe(true)
  await page.evaluate(() => window.releasePickerResponses())
  await choosePrimary(page, 'background-source', 'Background Source')
  await expect(page.getByRole('button', { name: 'Solo Art', exact: true })).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Search background (optional)…' })).toHaveValue('')
})

test('unmount aborts body parsing and prevents late pairing writes to the parent', async ({ page }) => {
  await page.getByRole('button', { name: 'Start game' }).click()
  await page.getByRole('button', { name: 'Open details for Player 1' }).click()
  await page.getByRole('button', { name: 'Player', exact: true }).click()
  await choosePrimary(page, 'pair', 'Pair Source')
  await page.getByRole('button', { name: 'Close', exact: true }).first().click()
  expect(await page.evaluate(() => window.pickerRequests.find(request => request.exact)?.aborted)).toBe(true)
  await page.evaluate(() => window.releasePickerResponses())
  await page.getByRole('button', { name: 'Open details for Player 1' }).click()
  await page.getByRole('button', { name: 'Player', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Search for a commander' })).toHaveValue('Pair Source')
  await expect(page.getByText('Partners with Pair Target', { exact: true })).toHaveCount(0)
  expect(await savedCommanders(page)).toEqual(['Pair Source'])
})

test('duplicate response names do not break keyed suggestion rendering', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.getByRole('textbox', { name: 'Search for a commander' }).first().fill('duplicate')
  await page.clock.runFor(300)
  await expect(page.getByRole('button', { name: 'Solo Art', exact: true })).toHaveCount(1)
  expect(errors).toEqual([])
})

test('a rejected body after closing the picker cannot write fallback art or change the original pod', async ({ page }) => {
  await choosePrimary(page, 'solo', 'Solo Art')
  await page.getByRole('button', { name: 'Start game' }).click()
  await page.getByRole('button', { name: 'Open details for Player 1' }).click()
  await page.getByRole('button', { name: 'Player', exact: true }).click()
  await page.getByLabel('Player 1 name').fill('Renamed')
  await choosePrimary(page, 'pair', 'Pair Source')
  await page.keyboard.press('Escape')
  const before = await page.evaluate(() => localStorage.getItem('mtg-life-counter'))
  await page.evaluate(() => window.releasePickerResponses(true))
  await page.clock.runFor(9000)
  expect(await page.evaluate(() => localStorage.getItem('mtg-life-counter'))).toEqual(before)
  expect(await savedCommanders(page)).toEqual(['Pair Source'])
  await page.reload()
  await expect(page.getByRole('button', { name: 'Open details for Renamed' })).toBeVisible()
  await page.getByRole('button', { name: 'Game menu' }).click()
  await page.getByRole('button', { name: 'Reset life' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Reset game' }).click()
  await page.getByRole('button', { name: 'Game menu' }).click()
  await page.getByRole('button', { name: 'New game' }).click()
  await page.getByRole('dialog', { name: 'Start a new game?' }).getByRole('button', { name: 'New game' }).click()
  await page.getByRole('button', { name: 'Reuse pod' }).click()
  await page.getByRole('button', { name: /Edit Player 1,/ }).click()
  await expect(page.getByLabel('Player 1 name')).toHaveValue('Player 1')
  await expect(page.getByLabel('Search for a commander').first()).toHaveValue('Solo Art')
})

test('new input immediately clears old suggestions and exposes a cancel action while loading', async ({ page }) => {
  const input = page.getByLabel('Search for a commander').first()
  await input.fill('solo')
  await page.clock.runFor(300)
  const result = page.getByRole('button', { name: 'Solo Art' })
  await expect(result).toBeVisible()
  await input.fill('slow-query')
  await expect(result).toHaveCount(0)
  await page.clock.runFor(300)
  await page.getByRole('button', { name: 'Clear commander' }).first().click()
  await page.evaluate(() => window.releasePickerResponses())
  await expect(result).toHaveCount(0)
  await expect(input).toHaveValue('')
})

test('unmount cancels an in-flight primary body read without publishing a selection', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Search for a commander' }).first().fill('slow-primary')
  await page.clock.runFor(300)
  await page.getByRole('button', { name: 'Start game' }).click()
  expect(await page.evaluate(() => window.pickerRequests[0]?.aborted)).toBe(true)
  await page.evaluate(() => window.releasePickerResponses())
  expect(await savedCommanders(page)).toEqual([])
})

test('unmount cancels a primary debounce before it starts any request', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Search for a commander' }).first().fill('solo')
  await page.getByRole('button', { name: 'Start game' }).click()
  await page.clock.runFor(500)
  expect(await page.evaluate(() => window.pickerRequests)).toEqual([])
})

test('an external selection replacement cancels the old generation', async ({ page }) => {
  await choosePrimary(page, 'solo', 'Solo Art')
  await page.getByRole('button', { name: 'Start game' }).click()
  await page.getByRole('button', { name: 'Game menu' }).click()
  await page.getByRole('button', { name: 'New game', exact: true }).click()
  await page.getByRole('dialog', { name: 'Start a new game?' })
    .getByRole('button', { name: 'New game', exact: true }).click()
  await page.getByRole('button', { name: /Edit Player 1,/ }).click()
  await choosePrimary(page, 'pair', 'Pair Source')
  await page.getByRole('button', { name: 'Reuse pod' }).click()
  await page.getByRole('button', { name: /Edit Player 1,/ }).click()
  expect(await page.evaluate(() => window.pickerRequests.find(request => request.exact)?.aborted)).toBe(true)
  await page.evaluate(() => window.releasePickerResponses())
  await expect(page.getByRole('textbox', { name: 'Search for a commander' }).first()).toHaveValue('Solo Art')
  await expect(page.getByText('Loading partner…', { exact: true })).toHaveCount(0)
})

test('a rate-limited pairing enrichment offers a retry for the same chosen primary', async ({ page }) => {
  await page.evaluate(() => window.pickerExactStatuses.push(429))
  await choosePrimary(page, 'pair', 'Pair Source')
  await expect(page.getByRole('alert').filter({ hasText: 'Paired commander unavailable' })).toBeVisible()
  await page.getByRole('button', { name: 'Retry pairing suggestion' }).click()
  expect(await page.evaluate(() => window.pickerRequests.filter(request => request.exact).map(request => request.exact)))
    .toEqual(['Pair Target', 'Pair Target'])
  await expect(page.getByText('Loading partner…', { exact: true })).toBeVisible()
  await page.evaluate(() => window.releasePickerResponses())
  await expect(page.getByText('Partners with Pair Target', { exact: true })).toBeVisible()
})

test('typing another primary cancels a retry before the replacement selection arrives', async ({ page }) => {
  await page.evaluate(() => window.pickerExactStatuses.push(429))
  await choosePrimary(page, 'pair', 'Pair Source')
  await page.getByRole('button', { name: 'Retry pairing suggestion' }).click()
  const input = page.getByRole('textbox', { name: 'Search for a commander' }).first()
  await input.fill('solo')
  await page.evaluate(() => window.releasePickerResponses())
  await expect(input).toHaveValue('solo')
  expect(await page.evaluate(() => window.pickerRequests.filter(request => request.exact).at(-1)?.aborted)).toBe(true)
  await expect(page.getByText('Partners with Pair Target', { exact: true })).toHaveCount(0)
  await page.clock.runFor(300)
  await page.getByRole('button', { name: 'Solo Art', exact: true }).click()
  await expect(input).toHaveValue('Solo Art')
})

test('the picker discloses search and artwork requests with the official API link', async ({ page }) => {
  const disclosure = page.getByText(/Search terms and browser request metadata go to Scryfall/).first()
  await expect(disclosure).toBeVisible()
  await expect(disclosure).toContainText('art requests go to its image host')
  await expect(disclosure.getByRole('link', { name: 'API details' })).toHaveAttribute('href', 'https://scryfall.com/docs/api')
})

test('empty results describe art and suggestions without asserting legality', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Search for a commander' }).first().fill('empty')
  await page.clock.runFor(300)
  await expect(page.getByRole('status').filter({ hasText: 'No commander art found' })).toBeVisible()
  await choosePrimary(page, 'background-source', 'Background Source')
  await page.getByRole('textbox', { name: 'Search background (optional)…' }).fill('empty')
  await page.clock.runFor(300)
  await expect(page.getByRole('status').filter({ hasText: 'No pairing suggestions found' })).toBeVisible()
})
