import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { startGame } from './helpers.js'

test('a throwing storage getter keeps an in-memory game playable', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('Unavailable') } }))
  await startGame(page, 2)
  await page.getByRole('button', { name: "Decrease Player 1's life" }).click()
  await expect(page.locator('[data-player-id="0"] [data-life-total]')).toHaveText('39')
  await expect(page.getByRole('status').filter({ hasText: /saving|storage/i })).toBeVisible()
})

test('a stale tab cannot overwrite a newer game or a new-game tombstone', async ({ page, context }) => {
  await startGame(page, 2)
  const raw = await page.evaluate(() => localStorage.getItem('mtg-life-counter'))
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByRole('toolbar', { name: 'Game controls' })).toBeVisible()
  expect(await other.evaluate(() => localStorage.getItem('mtg-life-counter'))).toBe(raw)
  await page.getByRole('button', { name: "Decrease Player 1's life" }).click()
  await expect(other.getByText(/another tab/i)).toBeVisible()
  await expect(other.getByRole('button', { name: "Increase Player 2's life" })).toBeDisabled()
  await page.getByRole('button', { name: 'Game menu' }).click()
  await page.getByRole('button', { name: 'New game', exact: true }).click()
  await page.getByRole('dialog', { name: 'Start a new game?' }).getByRole('button', { name: 'New game', exact: true }).click()
  await other.reload()
  await expect(other.getByRole('heading', { name: 'Set up your game' })).toBeVisible()
})

test('failed writes and clears warn once, recover and keep new games separate', async ({ page }) => {
  await startGame(page, 2)
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'mtg-life-counter' && window.name === 'full') throw new Error('Quota')
      original.call(this, key, value)
    }
    window.name = 'full'
  })
  const minus = page.getByRole('button', { name: "Decrease Player 1's life" })
  await minus.click()
  await minus.click()
  await expect(page.getByRole('status').filter({ hasText: 'Saving is unavailable' })).toHaveCount(1)
  await page.evaluate(() => { window.name = '' })
  await page.getByRole('button', { name: 'Retry storage' }).click()
  await expect(page.getByText(/Saving is unavailable/)).toHaveCount(0)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mtg-life-counter')!).players[0].life)).toBe(38)
  await page.evaluate(() => { window.name = 'full' })
  await page.getByRole('button', { name: 'Game menu' }).click()
  await page.getByRole('button', { name: 'New game' }).click()
  await page.getByRole('dialog', { name: 'Start a new game?' }).getByRole('button', { name: 'New game' }).click()
  await expect(page.getByText(/Clearing failed/)).toBeVisible()
  await page.evaluate(() => { window.name = '' })
  await page.getByRole('button', { name: 'Retry storage' }).click()
  await page.reload()
  await page.getByRole('button', { name: 'Start game' }).click()
  await minus.click()
  await page.reload()
  await expect(page.locator('[data-player-id="0"] [data-life-total]')).toHaveText('39')
})

test('future records stay intact while a local game can be played and exported', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('mtg-life-counter', '{"version":123}'))
  await startGame(page, 2)
  await page.getByRole('button', { name: "Decrease Player 1's life" }).click()
  await expect(page.locator('[data-player-id="0"] [data-life-total]')).toHaveText('39')
  expect(await page.evaluate(() => localStorage.getItem('mtg-life-counter'))).toBe('{"version":123}')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup', exact: true }).click()
  expect((await download).suggestedFilename()).toBe('forty-life-game-backup.json')
})

test('last pod failure is separate from gameplay and retry never copies live counters', async ({ page }) => {
  await page.addInitScript(() => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'forty-life-last-pod' && window.name !== 'retry') throw new Error('Quota')
      save.call(this, key, value)
    }
  })
  await startGame(page, 2)
  await expect(page.getByRole('status')).toContainText('last pod could not be saved')
  await page.getByRole('button', { name: "Decrease Player 1's life" }).click()
  await page.evaluate(() => { window.name = 'retry' })
  await page.getByRole('button', { name: 'Retry storage' }).click()
  await expect(page.getByRole('status')).toHaveCount(0)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('forty-life-last-pod')!).players[0])).toEqual({
    color: '#b91c1c', name: 'Player 1', commanders: [],
  })
  await page.reload()
  await expect(page.locator('[data-player-id="0"] [data-life-total]')).toHaveText('39')
})

test('taking control accepts the latest revision, never the stale tab snapshot', async ({ page, context }) => {
  await startGame(page, 2)
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByRole('toolbar')).toBeVisible()
  await page.getByRole('button', { name: "Decrease Player 1's life" }).click()
  await other.getByRole('button', { name: 'Review takeover' }).click()
  await other.getByRole('button', { name: 'Take control', exact: true }).click()
  await other.getByRole('button', { name: "Increase Player 2's life" }).click()
  await expect(page.getByText(/Another tab/)).toBeVisible()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mtg-life-counter')!).players.map((player: {life: number}) => player.life))).toEqual([39, 41])
})

test('local game and pod downloads contain only the intended data', async ({ page }) => {
  await startGame(page, 2)
  await page.getByRole('button', { name: "Decrease Player 1's life" }).click()
  await page.getByRole('button', { name: 'Open details for Player 2' }).click()
  await page.getByRole('button', { name: 'Player', exact: true }).click()
  const gameDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download game backup' }).click()
  const game = JSON.parse(await readFile(await (await gameDownload).path(), 'utf8'))
  expect(game).toMatchObject({ version: 1, format: 'forty-life-backup', kind: 'game' })
  expect(game.data.players[0].life).toBe(39)
  expect(game.data.persistence).toBeUndefined()
  expect(game.pod.players[0].life).toBeUndefined()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Game menu' }).click()
  await page.getByRole('button', { name: 'New game' }).click()
  await page.getByRole('dialog', { name: 'Start a new game?' }).getByRole('button', { name: 'New game' }).click()
  const podDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download pod backup' }).click()
  const pod = JSON.parse(await readFile(await (await podDownload).path(), 'utf8'))
  expect(pod.kind).toBe('pod')
  expect(pod.data).toEqual(game.pod)
})
