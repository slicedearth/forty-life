import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { exitFullscreenForResize, openSetup, startGame } from './helpers.js'

test.use({ serviceWorkers: 'block' })

function click(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true }).click()
}
async function menu(page: Page, view: string) {
  await click(page, 'Game menu')
  await click(page, view)
}
async function saved(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('mtg-life-counter')!))
}

test('setup and live table are playable at desktop and phone widths', async ({ page }, info) => {
  await openSetup(page)
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(page.getByRole('button', { name: /Edit .*seat/ })).toHaveCount(4)
    await page.screenshot({ path: info.outputPath('setup-' + width + '.png'), scale: 'css' })
    await expect(page.getByRole('button', { name: 'Start game' })).toBeInViewport({ ratio: 1, timeout: 1200 })
    expect(await page.locator('.setup').evaluate((el) => el.scrollWidth === el.clientWidth)).toBe(true)
  }
  await click(page, 'Start game')
  await exitFullscreenForResize(page)
  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(page.locator('[data-player-id]')).toHaveCount(4)
    await page.screenshot({ path: info.outputPath('board-' + width + '.png'), scale: 'css' })
  }
})

test('saved profiles, pod, style, rotation and swaps survive reload without live values', async ({
  page,
}) => {
  await openSetup(page)
  await click(page, 'Table settings')
  await click(page, 'minimal')
  await click(page, 'off')
  await click(page, 'Close')
  await click(page, 'Edit Player 1, seat 1')
  await page.getByLabel('Player 1 name').fill('Ada')
  await click(page, 'Rotate seat')
  await page.getByLabel('Second commander slot').check()
  await click(page, 'Save profile')
  await expect(page.getByText('Profile saved.')).toBeVisible()
  await page.getByLabel('Swap seats').selectOption('1')
  await click(page, 'Done')
  await click(page, 'Saved pods')
  await page.getByLabel('Pod name').fill('Friday')
  await click(page, 'Save pod')
  await expect(page.getByRole('button', { name: 'Use Friday' })).toBeVisible()
  await page.reload()
  await click(page, 'Saved pods')
  await click(page, 'Use Friday')
  await click(page, 'Start game')
  await click(page, "Decrease Ada's life")
  await page.reload()
  const game = await saved(page)
  expect(game.table).toMatchObject({ theme: 'minimal', haptics: 'off' })
  expect(game.players[1]).toMatchObject({ name: 'Ada', life: 39, rotation: 90 })
  expect(game.players[1].commanders).toHaveLength(2)
  await menu(page, 'New game')
  await page
    .getByRole('dialog', { name: 'Start a new game?' })
    .getByRole('button', { name: 'New game' })
    .click()
  await click(page, 'Edit Player 1, seat 1')
  await click(page, 'Use Ada')
  await click(page, 'Start game')
  expect((await saved(page)).players[0]).toMatchObject({ name: 'Ada', life: 40, rotation: 90 })
})

test('cumulative feedback, group undo and custom counters follow identities after a swap', async ({
  page,
}, info) => {
  await startGame(page, 3)
  await click(page, "Increase Player 1's life")
  await click(page, "Increase Player 1's life")
  await expect(page.locator('.change')).toHaveText('+2')
  await menu(page, 'Group life')
  await page.getByRole('checkbox', { name: 'Player 3' }).uncheck()
  await click(page, '-5 life')
  expect((await saved(page)).players.map((p: { life: number }) => p.life)).toEqual([37, 35, 40])
  await menu(page, 'History')
  await expect(page.getByRole('listitem')).toHaveCount(3)
  await click(page, 'Undo last change')
  await click(page, 'Close')
  await click(page, 'Open details for Player 1')
  await page.screenshot({ path: info.outputPath('counters.png'), scale: 'css' })
  await page.getByLabel('Counter name').fill('Clues')
  await click(page, 'Add counter')
  await click(page, 'Increase Clues for Player 1')
  await expect(page.getByRole('button', { name: 'Remove Clues' })).toBeDisabled()
  await click(page, 'Player')
  await page.getByLabel('Swap seats').selectOption('2')
  await click(page, 'Close')
  await click(page, 'Undo')
  expect((await saved(page)).players[2]).toMatchObject({
    id: 0,
    life: 42,
    counters: [{ name: 'Clues', value: 0 }],
  })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
  expect((await saved(page)).players[2].counters).toEqual([{ name: 'Clues', value: 0 }])
})

test('turns and random choices skip eliminated players, with manual reinstatement', async ({ page }) => {
  await startGame(page, 3)
  await click(page, 'Open details for Player 2')
  await click(page, 'Player')
  await click(page, 'Mark eliminated')
  await expect(page.getByRole('button', { name: "Increase Player 2's life" })).toBeDisabled()
  await menu(page, 'Turns')
  await click(page, 'Player 1')
  await menu(page, 'Turns')
  await click(page, 'Next turn')
  await page.reload()
  expect((await saved(page)).turn).toEqual({ playerId: 2, number: 2 })
  await menu(page, 'Randomiser')
  await click(page, 'D20')
  await expect(page.locator('output')).toContainText(/D20: (?:[1-9]|1[0-9]|20)$/)
  await click(page, 'Flip coin')
  await expect(page.locator('output')).toContainText(/Heads|Tails/)
  await click(page, 'Random player')
  await expect(page.locator('output')).toContainText(/Player [13]/)
  await click(page, 'Close')
  await click(page, 'Open details for Player 2')
  await click(page, 'Player')
  await click(page, 'Reinstate player')
  await expect(page.getByRole('button', { name: "Increase Player 2's life" })).toBeEnabled()
})

test('game files require review; malformed files, cancel and quota failures leave play intact', async ({
  page,
}) => {
  await startGame(page, 2)
  await click(page, "Decrease Player 1's life")
  await menu(page, 'Backups')
  const downloading = page.waitForEvent('download')
  await click(page, 'Download game backup')
  const download = await downloading
  const file = {
    name: 'game.json',
    mimeType: 'application/json',
    buffer: await readFile(await download.path()),
  }
  await click(page, 'Close')
  await click(page, "Decrease Player 1's life")
  await menu(page, 'Backups')
  await click(page, 'Restore backup')
  const input = page.getByLabel('Forty Life backup')
  await input.setInputFiles({ ...file, buffer: Buffer.from('{}') })
  await expect(page.getByRole('alert')).toContainText('Invalid')
  await input.setInputFiles(file)
  await expect(page.getByText(/Player 1.*39 life/)).toBeVisible()
  await click(page, 'Cancel')
  const before = await saved(page)
  expect(before.players[0].life).toBe(38)
  await click(page, 'Restore backup')
  await input.setInputFiles(file)
  await page.evaluate(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function () {
      Storage.prototype.setItem = set
      throw new DOMException('Quota', 'QuotaExceededError')
    }
  })
  await click(page, 'Restore game')
  await expect(page.getByRole('alert')).toContainText('Could not confirm')
  expect(await saved(page)).toEqual(before)
  await click(page, 'Restore game')
  await expect(page.locator('[data-life-total]').first()).toHaveText('39')
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
  await page.reload()
  await expect(page.locator('[data-life-total]').first()).toHaveText('39')
})
test('all layouts and rotation leave six life controls and corner actions reachable', async ({
  page,
}, info) => {
  await startGame(page, 6)
  await exitFullscreenForResize(page)
  for (const layout of ['rows', 'around', 'sides']) {
    await menu(page, 'Table settings')
    await click(page, layout)
    await click(page, 'Close')
    for (const [width, height] of [
      [320, 568],
      [667, 320],
    ]) {
      await page.setViewportSize({ width, height })
      await page.screenshot({ path: info.outputPath(layout + '-' + width + '.png'), scale: 'css' })
      const errors = await page.locator('[data-player-id]').evaluateAll((cells) => {
        const errors: string[] = []
        for (const cell of cells) {
          const rect = cell.getBoundingClientRect()
          for (const el of cell.querySelectorAll('button, [data-player-name], [data-life-total]')) {
            const r = el.getBoundingClientRect()
            if (!r.width) continue
            const label = el.getAttribute('aria-label') ?? el.textContent
            if (
              r.left < rect.left - 1 ||
              r.right > rect.right + 1 ||
              r.top < rect.top - 1 ||
              r.bottom > rect.bottom + 1
            )
              errors.push('outside ' + label)
            if (
              el.matches('button') &&
              !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
            )
              errors.push('blocked ' + label)
          }
        }
        return errors
      })
      expect.soft(errors, layout + ' ' + width).toEqual([])
    }
  }
})

test('importing a different game never bundles this device’s unrelated last pod', async ({ page }) => {
  await startGame(page, 2)
  await menu(page, 'Backups')
  const download = page.waitForEvent('download')
  await click(page, 'Download game backup')
  const file = {
    name: 'import.json',
    mimeType: 'application/json',
    buffer: await readFile(await (await download).path()),
  }
  await click(page, 'Close')
  await menu(page, 'New game')
  await page
    .getByRole('dialog', { name: 'Start a new game?' })
    .getByRole('button', { name: 'New game' })
    .click()
  await click(page, '4')
  await click(page, 'Start game')
  await menu(page, 'Backups')
  await click(page, 'Restore backup')
  await page.getByLabel('Forty Life backup').setInputFiles(file)
  await click(page, 'Restore game')
  await page.reload()
  await menu(page, 'Backups')
  const exported = page.waitForEvent('download')
  await click(page, 'Download game backup')
  const data = JSON.parse(await readFile(await (await exported).path(), 'utf8'))
  expect(data.pod.players).toHaveLength(2)
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('forty-life-last-pod')!).players.length)
  ).toBe(4)
})
