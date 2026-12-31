import { expect, test, type Page } from '@playwright/test'
import type { Player } from '../src/lib/types.js'
import { startGame } from './helpers.js'

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue()
    : route.abort())
})

async function savedPlayers(page: Page): Promise<Player[]> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('mtg-life-counter')!).players)
}

async function restorePartners(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const art = {
      name: 'Same commander',
      imageUrl: 'https://cards.scryfall.io/art_crop/front/a/b/fixture.jpg',
      partnerMode: 'partner',
      partnerWithName: null,
    }
    localStorage.setItem('mtg-life-counter', JSON.stringify({
      version: 1,
      startingLife: 40,
      monarchId: null,
      initiativeId: null,
      dayNight: 'day',
      players: [
        { id: 0, name: 'Alice', color: '#b91c1c', life: 40, poison: 0, commanders: [art, art], commanderTax: [2, 6], commanderDamage: {} },
        { id: 1, name: 'Bob', color: '#c2410c', life: 40, poison: 0, commanders: [], commanderTax: [0], commanderDamage: { 0: 21 } },
      ],
    }))
  })
  await page.goto('/')
  await expect(page.getByRole('toolbar', { name: 'Game controls' })).toBeVisible()
}

test('player detail dialogs trap focus and restore their opener in both orientations', async ({ page }) => {
  await startGame(page, 2)
  for (const name of ['Player 1', 'Player 2']) {
    const opener = page.getByRole('button', { name: `Open details for ${name}` })
    await opener.focus()
    await opener.click()
    const dialog = page.getByRole('dialog', { name: 'Player details' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveAttribute('open', '')
    await expect(dialog).toHaveAccessibleDescription(`Life, poison, commander tax and damage for ${name}.`)
    await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toHaveCount(1)
    for (const direction of ['Tab', 'Shift+Tab']) {
      for (let index = 0; index < 24; index++) {
        await page.keyboard.press(direction)
        expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
      }
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(opener).toBeFocused()
  }
})

test('inside interaction stays open and a backdrop click dismisses the damage dialog', async ({ page }) => {
  await startGame(page, 6)
  const opener = page.locator('[data-player-id="0"]').getByRole('button', { name: 'Assign commander damage' })
  await opener.focus()
  await opener.click()
  const dialog = page.getByRole('dialog', { name: 'Commander damage' })
  await expect(dialog.locator('[data-commander-id]')).toHaveCount(6)
  await dialog.locator('[data-commander-id]').first().getByText('Commander - Player 1, slot 1', { exact: true }).click()
  await expect(dialog).toBeVisible()
  const bounds = await dialog.boundingBox()
  expect(bounds).not.toBeNull()
  if (bounds) {
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.y).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  }
  await page.mouse.click(2, 2)
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test('no-art slots retain independent tax, controller, and self-damage identities', async ({ page }) => {
  await startGame(page, 2)
  await page.getByRole('button', { name: 'Open details for Player 2' }).click()
  const dialog = page.getByRole('dialog', { name: 'Player details' })
  await dialog.getByRole('button', { name: 'Add secondary commander slot' }).click()
  await expect(dialog.locator('[data-tax-commander-id]')).toHaveCount(2)
  const [primary, secondary] = (await savedPlayers(page))[1].commanders
  await dialog.getByRole('button', { name: 'Increase commander tax for Commander - Player 2, slot 2 by two' }).click()
  await dialog.getByRole('combobox', { name: 'Controller for Commander - Player 2, slot 2' }).selectOption('0')
  await page.getByRole('button', { name: 'Damage', exact: true }).click()
  await expect(dialog.locator('[data-commander-id]')).toHaveCount(3)
  await dialog.getByRole('button', { name: 'Add one commander damage from Commander - Player 2, slot 2 to Player 2' }).click()
  const recipient = (await savedPlayers(page))[1]
  expect(recipient.commanders[0]).toMatchObject({ id: primary.id, art: null, tax: 0, controllerId: 1 })
  expect(recipient.commanders[1]).toMatchObject({ id: secondary.id, art: null, tax: 2, controllerId: 0 })
  expect(recipient.commanderDamage[secondary.id]).toBe(1)
  expect(recipient.commanderDamage[primary.id] ?? 0).toBe(0)
  for (const button of await dialog.locator('[data-commander-id] button, [data-tax-commander-id] button').all()) {
    const bounds = await button.boundingBox()
    expect(bounds?.width).toBeGreaterThanOrEqual(44)
    expect(bounds?.height).toBeGreaterThanOrEqual(44)
  }
})

test('duplicate-name slots survive art clearing with their tax and damage unchanged', async ({ page }) => {
  await restorePartners(page)
  await page.getByRole('button', { name: 'Open details for Alice' }).click()
  const dialog = page.getByRole('dialog', { name: 'Player details' })
  await expect(dialog.locator('[data-tax-commander-id]')).toHaveCount(2)
  await page.getByRole('button', { name: 'Damage', exact: true }).click()
  await dialog.getByRole('button', { name: 'Add one commander damage from Same commander - Alice, slot 2 to Alice' }).click()
  const [primary, secondary] = (await savedPlayers(page))[0].commanders
  await page.getByRole('button', { name: 'Player', exact: true }).click()
  await dialog.getByRole('button', { name: 'Clear commander', exact: true }).click()
  await page.getByRole('button', { name: 'Counters', exact: true }).click()
  await expect(dialog.locator('[data-tax-commander-id]')).toHaveCount(2)
  const alice = (await savedPlayers(page))[0]
  expect(alice.commanders[0]).toMatchObject({ id: primary.id, art: null, tax: 2 })
  expect(alice.commanders[1]).toMatchObject({ id: secondary.id, art: null, tax: 6 })
  expect(alice.commanderDamage[secondary.id]).toBe(1)
})

test('legacy aggregate damage requires exact allocation and remains separate per commander', async ({ page }) => {
  await restorePartners(page)
  await page.getByRole('button', { name: 'Open details for Bob' }).click()
  const dialog = page.getByRole('dialog', { name: 'Player details' })
  await page.getByRole('button', { name: 'Damage', exact: true }).click()
  const legacy = dialog.locator('[data-legacy-owner-id="0"]')
  await expect(legacy).toContainText('21 unresolved aggregate commander damage')
  await expect(legacy).toContainText('Not counted as lethal commander damage.')
  const resolve = legacy.getByRole('button', { name: 'Resolve legacy damage from Alice' })
  await expect(resolve).toBeDisabled()
  await legacy.getByRole('spinbutton', { name: 'Allocate unresolved damage to Same commander - Alice, slot 1' }).fill('11')
  await legacy.getByRole('spinbutton', { name: 'Allocate unresolved damage to Same commander - Alice, slot 2' }).fill('9')
  await expect(resolve).toBeDisabled()
  await legacy.getByRole('spinbutton', { name: 'Allocate unresolved damage to Same commander - Alice, slot 2' }).fill('10')
  await expect(resolve).toBeEnabled()
  await resolve.click()
  const [primary, secondary] = (await savedPlayers(page))[0].commanders
  await expect(legacy).toHaveCount(0)
  const bob = (await savedPlayers(page))[1]
  expect(bob.commanderDamage).toMatchObject({ [primary.id]: 11, [secondary.id]: 10 })
  expect(bob.legacyCommanderDamage).toEqual({})
})
