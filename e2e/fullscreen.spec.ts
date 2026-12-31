import { expect, test, type Page } from '@playwright/test'
import { openSetup, startGame } from './helpers.js'

test.use({ serviceWorkers: 'block' })

async function mockFullscreen(page: Page) {
  // Mobile WebKit emulation need not provide the native full-screen API.
  await page.addInitScript(() => {
    let element: Element | null = null
    Object.defineProperties(document, {
      fullscreenEnabled: { value: true },
      fullscreenElement: { get: () => element },
      exitFullscreen: { value: async () => {
        element = null
        document.dispatchEvent(new Event('fullscreenchange'))
      } },
    })
    // Mobile WebKit removes Element's fullscreen methods during navigation.
    // Mock only the document root, which is what the app requests.
    HTMLHtmlElement.prototype.requestFullscreen = async function () {
      const root = document.documentElement
      root.dataset.requests = String(Number(root.dataset.requests ?? 0) + 1)
      element = this
      document.dispatchEvent(new Event('fullscreenchange'))
    }
  })
}

test('a valid mobile start requests full screen once, but a reload does not', async ({ page }) => {
  await mockFullscreen(page)
  await page.setViewportSize({ width: 862, height: 302 })
  await openSetup(page)
  const start = page.getByRole('button', { name: 'Start game' })
  const life = page.getByLabel('Custom starting life')
  await life.fill('0')
  await start.tap()
  await expect(life).toHaveAttribute('aria-invalid', 'true')
  expect(await page.locator('html').getAttribute('data-requests')).toBeNull()
  await life.fill('37')
  await start.tap()
  await expect(page.locator('[data-life-total]').first()).toHaveText('37')
  expect(await page.locator('html').getAttribute('data-requests')).toBe('1')
  await expect(page.getByRole('button', { name: 'Exit full screen' })).toBeVisible()
  await page.reload()
  await expect(page.locator('[data-life-total]').first()).toHaveText('37')
  expect(await page.locator('html').getAttribute('data-requests')).toBeNull()
})

test.describe('mouse and keyboard', () => {
  test.use({ hasTouch: false, isMobile: false })

  test('a narrow desktop window keeps full screen manual', async ({ page }) => {
    await mockFullscreen(page)
    await startGame(page)
    expect(await page.locator('html').getAttribute('data-requests')).toBeNull()
    await page.getByRole('button', { name: 'Enter full screen' }).click()
    await expect(page.getByRole('button', { name: 'Exit full screen' })).toBeVisible()
  })
})

test('full screen follows the browser across setup, play, exit and dismissal', async ({ page }) => {
  await mockFullscreen(page)
  await openSetup(page)
  const enter = page.getByRole('button', { name: 'Enter full screen' })
  const exit = page.getByRole('button', { name: 'Exit full screen' })
  await enter.press('Enter')
  await expect(exit).toBeVisible()
  await page.getByRole('button', { name: 'Start game' }).click()
  expect(await page.locator('html').getAttribute('data-requests')).toBe('1')
  await page.getByRole('button', { name: "Decrease Player 1's life" }).click()
  await exit.click()
  await enter.click()
  await expect(exit).toBeVisible()
  await page.clock.install()
  await page.getByRole('button', { name: "Decrease Player 1's life" }).hover()
  await page.mouse.down()
  await page.clock.runFor(200)
  await page.evaluate(() => document.exitFullscreen())
  await expect(enter).toBeVisible()
  await page.clock.runFor(700)
  await page.mouse.up()
  await expect(page.locator('[data-life-total]').first()).toHaveText('39')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('[data-life-total]').first()).toHaveText('40')
})

test('a mobile start enters native full screen when supported', async ({ page }) => {
  await openSetup(page)
  const enabled = await page.evaluate(() => document.fullscreenEnabled === true)
  test.skip(!enabled, 'Browser does not offer document full screen')
  await page.getByRole('button', { name: 'Start game' }).tap()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true)
  await page.getByRole('button', { name: 'Exit full screen' }).click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
})

test('denied or disabled full screen never blocks gameplay', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(document, 'fullscreenEnabled', { value: !sessionStorage.getItem('denied') })
    document.exitFullscreen = async () => {}
    HTMLHtmlElement.prototype.requestFullscreen = async () => { throw new Error('Denied') }
  })
  await startGame(page)
  const button = page.getByRole('button', { name: 'Enter full screen' })
  await expect(page.getByRole('status')).toHaveCount(0)
  await button.click()
  await expect(page.getByRole('status')).toContainText('Full screen unavailable')
  await expect(button).toBeEnabled()
  await page.getByRole('button', { name: "Increase Player 1's life" }).click()
  await page.evaluate(() => sessionStorage.setItem('denied', 'true'))
  await page.reload()
  await expect(page.locator('[data-life-total]').first()).toHaveText('41')
  await expect(button).toHaveCount(0)
})
