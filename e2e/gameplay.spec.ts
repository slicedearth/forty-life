import { expect, test } from '@playwright/test'
import { openSetup, startGame } from './helpers.js'

test('invalid starting life never falls back to the preset or changes on reload', async ({ page }) => {
  await openSetup(page)
  const input = page.getByLabel('Custom starting life')
  for (const value of ['0', '-1', '20.5', '1e3', '10000', '99999999999999999999', '1e']) {
    await input.fill(value)
    await page.getByRole('button', { name: 'Start game' }).click()
    await expect(page.getByRole('alert')).toContainText('1 to 9999')
    await expect(input).toHaveAttribute('aria-invalid', 'true')
  }
  await input.fill('9999')
  await page.getByRole('button', { name: 'Start game' }).click()
  await page.getByRole('button', { name: "Increase Player 1's life" }).click()
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
  await page.reload()
  await expect(page.locator('[data-player-id="0"] [data-life-total]')).toHaveText('9999')
})

test('roles and theme survive reload, but are not undoable and reset with the game', async ({ page }) => {
  await startGame(page, 2)
  await page.getByRole('button', { name: 'Open details for Player 1' }).press('Enter')
  await page.getByRole('button', { name: 'Take monarch' }).press('Space')
  await page.getByRole('button', { name: 'Take initiative' }).press('Enter')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Switch to night' }).press('Enter')
  const undo = page.getByRole('button', { name: 'Undo' })
  await expect(undo).toBeDisabled()
  await page.getByRole('button', { name: "Decrease Player 1's life" }).press('Space')
  await expect(undo).toBeEnabled()
  await page.reload()
  await expect(undo).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Switch to day' })).toBeVisible()
  await expect(page.locator('[data-player-id="0"] .status-chip')).toHaveCount(2)
  await page.getByRole('button', { name: 'Game menu' }).press('Enter')
  const reset = page.getByRole('button', { name: 'Reset life' })
  await reset.press('Enter')
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(reset).toBeFocused()
  await reset.press('Enter')
  await page.getByRole('button', { name: 'Reset game' }).press('Enter')
  await expect(page.locator('.status-chip')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Switch to night' })).toBeVisible()
})

test('life, poison, Undo, and reset remain consistent', async ({ page }) => {
  await startGame(page, 2)

  const playerOne = page.locator('[data-player-id="0"]')
  await page.getByRole('button', { name: "Decrease Player 1's life" }).click()
  await expect(playerOne.getByText('39', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(playerOne.getByText('40', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Open details for Player 1' }).click()
  const poison = page.locator('section').filter({ hasText: 'Poison (10 is lethal)' })
  await poison.getByRole('button', { name: /Increase poison/ }).click()
  await expect(poison.getByText('1', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Undo' }).click()
  await page.getByRole('button', { name: 'Open details for Player 1' }).click()
  await expect(page.locator('section').filter({ hasText: 'Poison (10 is lethal)' }).getByText('0', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: "Decrease Player 1's life" }).click()
  await page.getByRole('button', { name: 'Game menu' }).click()
  await page.getByRole('button', { name: 'Reset life' }).click()
  await expect(page.getByRole('dialog', { name: 'Reset this game?' })).toBeVisible()
  await page.getByRole('button', { name: 'Reset game' }).click()
  await expect(playerOne.getByText('40', { exact: true })).toBeVisible()
})

test('a running game is restored from validated local storage', async ({ page }) => {
  await startGame(page, 2)
  await page.getByRole('button', { name: "Decrease Player 1's life" }).click()
  await page.reload()

  await expect(page.locator('[data-player-id="0"]').getByText('39', { exact: true })).toBeVisible()
  await expect(page.getByRole('toolbar', { name: 'Game controls' })).toBeVisible()
})

test('the last pod can be reused without restoring game counters', async ({ page }) => {
  await openSetup(page)
  await page.getByRole('button', { name: '2', exact: true }).click()
  await page.getByRole('button', { name: /, seat 1$/ }).click()
  await page.getByRole('textbox', { name: 'Player 1 name' }).fill('Alice')
  await page.getByRole('button', { name: /, seat 2$/ }).click()
  await page.getByRole('textbox', { name: 'Player 2 name' }).fill('Bob')
  await page.getByLabel('Custom starting life').fill('37')
  await page.getByRole('button', { name: 'Start game' }).click()

  await page.getByRole('button', { name: 'Open details for Alice' }).click()
  const poison = page.locator('section').filter({ hasText: 'Poison (10 is lethal)' })
  await poison.getByRole('button', { name: /Increase poison/ }).click()
  await page.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Game menu' }).click()
  await page.getByRole('button', { name: 'New game' }).click()
  await page.getByRole('dialog', { name: 'Start a new game?' })
    .getByRole('button', { name: 'New game' })
    .click()
  await expect(page.getByRole('heading', { name: 'Set up your game' })).toBeVisible()

  await page.getByRole('button', { name: 'Reuse pod' }).click()
  await expect(page.getByRole('button', { name: '2', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /, seat 1$/ }).click()
  await expect(page.getByRole('textbox', { name: 'Player 1 name' })).toHaveValue('Alice')
  await page.getByRole('button', { name: /, seat 2$/ }).click()
  await expect(page.getByRole('textbox', { name: 'Player 2 name' })).toHaveValue('Bob')
  await expect(page.getByLabel('Custom starting life')).toHaveValue('37')

  await page.getByRole('button', { name: 'Start game' }).click()
  await expect(page.locator('[data-player-id="0"]').getByText('37', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Open details for Alice' }).click()
  await expect(page.locator('section').filter({ hasText: 'Poison (10 is lethal)' }).getByText('0', { exact: true })).toBeVisible()
})

test('life changes provide visible and assistive feedback', async ({ page }) => {
  await startGame(page, 2)

  const playerOne = page.locator('[data-player-id="0"]')
  await page.getByRole('button', { name: "Decrease Player 1's life" }).click()

  await expect(playerOne.locator('[data-life-total]')).toHaveClass(/life-decrease/)
  await expect(page.locator('[data-game-announcement]')).toHaveText(
    'Player 1 lost 1 life. 39 life remaining.'
  )

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('[data-game-announcement]')).toHaveText(
    'Undid the last life change for Player 1.'
  )
})
