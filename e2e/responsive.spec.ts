import { expect, test } from '@playwright/test'
import { exitFullscreenForResize, expectNoPageOverflow, startGame } from './helpers.js'

test('short four-player tables give both rows the full height with a side rail', async ({ page }, info) => {
  await page.setViewportSize({ width: 862, height: 302 })
  await startGame(page, 4)
  await exitFullscreenForResize(page)
  for (const [width, height] of [[862, 302], [667, 320], [915, 412]]) {
    await page.setViewportSize({ width, height })
    await page.screenshot({ path: info.outputPath('landscape-four-' + width + '.png'), scale: 'css' })
    const toolbar = await page.getByRole('toolbar').boundingBox()
    expect.soft(toolbar!.width).toBeLessThanOrEqual(56)
    expect.soft(toolbar!.x).toBeGreaterThanOrEqual(width - 60)
    const cells = await page.locator('[data-player-id]').evaluateAll(nodes => nodes.map(node => {
      const seat = node.getBoundingClientRect()
      const life = node.querySelector('[data-life-total]')!.getBoundingClientRect()
      const name = node.querySelector('[data-player-name]')!.getBoundingClientRect()
      return {
        height: seat.height, right: seat.right, font: life.height,
        offset: Math.abs((life.top + life.bottom - seat.top - seat.bottom) / 2),
        gap: Math.max(name.top - life.bottom, life.top - name.bottom),
        tools: [...node.querySelectorAll('.icon-tool')].map(b => b.getBoundingClientRect().width),
      }
    }))
    for (const seat of cells) {
      expect.soft(seat.height).toBeGreaterThanOrEqual(height / 2 - 3)
      expect.soft(seat.right).toBeLessThanOrEqual(toolbar!.x)
      expect.soft(seat.font).toBeGreaterThanOrEqual(50)
      expect.soft(seat.offset).toBeLessThanOrEqual(2)
      expect.soft(seat.gap).toBeGreaterThanOrEqual(4)
      expect.soft(seat.tools).toHaveLength(2)
      for (const width of seat.tools) expect.soft(width).toBeCloseTo(44, 2)
    }
  }
})

test('compact seats keep long totals, signs and status badges clear of each other', async ({ page }, info) => {
  await page.setViewportSize({width: 667, height: 320})
  await startGame(page, 6)
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('mtg-life-counter')!)
    const player = state.players[1]
    player.life = -9999
    player.poison = 9
    player.commanders[0].tax = 6
    player.commanderDamage[state.players[0].commanders[0].id] = 20
    state.initiativeId = state.monarchId = player.id
    localStorage.setItem('mtg-life-counter', JSON.stringify(state))
  })
  await page.reload()
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '125%'
    document.querySelector('main')!.style.padding = '8px 6px 12px'
  })
  const player = page.locator('[data-player-id="1"]')
  await expect(player.locator('.status-chip')).toHaveCount(4)
  await expect(player.locator('[data-life-total]')).toHaveText('-9999')
  await page.screenshot({ path: info.outputPath('dense-status.png'), scale:'css' })
  const checkReadouts = () => player.evaluate(cell => {
    const readouts = [...cell.querySelectorAll<HTMLElement>(
      '[data-player-name], .status-chip, [data-life-total], [data-life-row] svg, .icon-tool, .icon-tool span'
    )]
    const bounds = cell.getBoundingClientRect()
    const errors = []
    const status = cell.querySelector<HTMLElement>('[data-player-status]')!
    if (status.scrollWidth > status.clientWidth + 1) errors.push('clipped status row')
    for (const [i, el] of readouts.entries()) {
      const box = el.getBoundingClientRect()
      const label = el.title || el.textContent
      if (el.matches('[data-player-name], .status-chip') && el.scrollWidth > el.clientWidth + 1)
        errors.push('clipped ' + label)
      if (box.left < bounds.left || box.right > bounds.right || box.top < bounds.top || box.bottom > bounds.bottom)
        errors.push('outside ' + label)
      for (const other of readouts.slice(i + 1)) {
        if (el.contains(other)) continue
        const b = other.getBoundingClientRect()
        if (box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top)
          errors.push('overlap: ' + label + ' and ' + other.textContent)
      }
    }
    return errors
  })
  expect(await checkReadouts()).toEqual([])
  // Fixed-width glyphs also exercise wrapping on hosts with narrower default fonts.
  await player.evaluate(cell => { cell.style.fontFamily = '"Liberation Mono", monospace' })
  for (const [width, height] of [[667, 320], [715, 296]]) {
    await page.setViewportSize({ width, height })
    expect(await checkReadouts(), `wide text at ${width}x${height}`).toEqual([])
  }
})

test('2-6 seats stay usable at narrow widths and short heights with enlarged text', async ({ page }, testInfo) => {
  for (const count of [2, 3, 4, 5, 6]) {
    await page.setViewportSize({ width: 320, height: 568 })
    await startGame(page, count)
    await exitFullscreenForResize(page)
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '125%'
      document.querySelector('main')!.style.padding = '8px 6px 12px'
    })
    for (const [width, height] of [[320, 568], [667, 320], [915, 320]]) {
      await page.setViewportSize({ width, height })
      await expectNoPageOverflow(page)
      if (count === 6) await page.screenshot({ path: testInfo.outputPath(`six-${width}.png`), scale: 'css' })
      const problems = await page.evaluate(() => {
        const errors = []
        const toolbar = document.querySelector('[role="toolbar"]')!.getBoundingClientRect()
        for (const cell of document.querySelectorAll('[data-player-id]')) {
          const bounds = cell.getBoundingClientRect()
          for (const control of cell.querySelectorAll('[data-player-name], [data-life-row], .icon-tool, .damage-pips button')) {
            const box = control.getBoundingClientRect()
            if (!box.width) continue
            const label = control.getAttribute('aria-label') ?? control.textContent
            if (control.matches('[data-player-name]') && control.scrollWidth > control.clientWidth + 1) errors.push('truncated: ' + label)
            if (box.left < bounds.left || box.right > bounds.right || box.top < bounds.top || box.bottom > bounds.bottom) errors.push('outside: ' + label)
            if (box.bottom > toolbar.top && box.top < toolbar.bottom && box.left < toolbar.right && box.right > toolbar.left) errors.push('toolbar: ' + label)
            if (control.matches('button') && !control.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))) errors.push('unreachable: ' + label)
          }
          const icons = [...cell.querySelectorAll('.icon-tool, .damage-pips')].map(node => node.getBoundingClientRect()).filter(r => r.width)
          if (icons.length < 2 || icons.some((a,i) => icons.slice(i+1).some(b =>
            a.left < b.right+3 && a.right+3 > b.left && a.top < b.bottom+3 && a.bottom+3 > b.top))) errors.push('overlap: ' + cell.getAttribute('data-player-id'))
        }
        return errors
      })
      expect.soft(problems, `${count} players at ${width}x${height}`).toEqual([])
    }
    await page.getByRole('button', { name: 'Game menu' }).click()
    await page.getByRole('button', { name: 'New game' }).click()
    await page.getByRole('dialog', { name: 'Start a new game?' }).getByRole('button', { name: 'New game' }).click()
  }
})

test('rotated modal controls scroll into reach as the viewport shrinks', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await startGame(page, 6)
  await exitFullscreenForResize(page)
  await page.getByRole('button', { name: 'Open details for Player 1' }).click()
  const dialog = page.getByRole('dialog')
  await page.getByRole('button', { name: 'Player', exact: true }).click()
  await dialog.getByLabel('Player 1 name').focus()
  await page.evaluate(() => { document.documentElement.style.fontSize = '125%' })
  await page.setViewportSize({ width: 320, height: 275 })
  await dialog.getByLabel('Player 1 name').fill('Long name on a narrow screen')
  await page.getByRole('button', { name: 'Counters', exact: true }).click()
  await dialog.getByRole('button', { name: /Increase commander tax/ }).click()
  await dialog.getByRole('button', { name: /Increase poison/ }).click()
  await page.getByRole('button', { name: 'Damage', exact: true }).click()
  await dialog.getByRole('button', { name: /Add one commander damage from Commander - Player 6/ }).click()
  await expect(dialog.locator('[data-commander-id]').last()).toContainText('1')
  const overflow = await dialog.locator('.modal-content').evaluate(element => {
    const box = element.getBoundingClientRect()
    const outside = [...element.querySelectorAll('*')].filter(child => {
      const rect = child.getBoundingClientRect()
      return rect.width && (rect.right > box.right + 1 || rect.left < box.left - 1)
    })
    const wide = [...element.querySelectorAll('*')].filter(child => child.scrollWidth > child.clientWidth + 2)
    return { width: element.scrollWidth - element.clientWidth, outside: outside.map(child => child.outerHTML.slice(0, 100)),
      wide: wide.map(child => child.tagName + ' ' + child.className + ' ' + child.scrollWidth) }
  })
  expect(overflow.outside).toEqual([])
  expect(overflow.width, overflow.wide.join('\n')).toBeLessThanOrEqual(1)
  await page.screenshot({ path: testInfo.outputPath('reduced-height.png'), scale: 'css' })
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Game menu' }).click()
  await page.getByRole('button', { name: 'New game' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
})

test('browser zoom remains available over the game after exiting full screen', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP page scaling requires Chromium')
  await startGame(page, 6)
  await exitFullscreenForResize(page)
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 25, bottom: 19, left: 6, right: 8 } })
  await expect(page.locator('main')).toHaveCSS('padding-top', '25px')
  await expect(page.locator('main')).toHaveCSS('padding-bottom', '19px')
  await page.getByRole('button', { name: 'Open details for Player 2' }).click()
  const box = await page.getByRole('dialog').boundingBox()
  expect(box!.y).toBeGreaterThanOrEqual(25)
  expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height - 19)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
  const life = page.getByRole('button', { name: "Decrease Player 2's life" })
  await expect(life).toHaveCSS('touch-action', 'pinch-zoom')
  // Start both fingers on the same life control. Chromium's synthetic pinch
  // chooses a platform-specific span that can start on two different seats.
  const rect = await life.boundingBox()
  if (!rect) throw new Error('Missing life control')
  const fingers = (spread: number) => [-1, 1].map((direction, id) => ({
    id: id + 1,
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height * (0.5 + direction * spread),
  }))
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(0.25) })
  for (let step = 1; step <= 10; step++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(0.25 + step / 10) })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(() => page.evaluate(() => visualViewport?.scale)).toBeGreaterThan(1.3)
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 })
  await expect(page.locator('[data-life-total]')).toHaveText(Array(6).fill('40'))
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
})

test('six-player portrait layout uses the compact commander-damage menu without overflow', async ({ page }) => {
  await startGame(page, 6)
  await expectNoPageOverflow(page)

  const damageButtons = page.getByRole('button', { name: 'Assign commander damage' })
  await expect(damageButtons).toHaveCount(6)
  await damageButtons.first().click()
  await expect(page.getByRole('dialog', { name: 'Commander damage' })).toBeVisible()
})

test('short landscape layout keeps controls inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 })
  await startGame(page, 6)
  await expectNoPageOverflow(page)

  const toolbar = await page.getByRole('toolbar', { name: 'Game controls' }).boundingBox()
  expect(toolbar).not.toBeNull()
  if (toolbar) {
    expect(toolbar.x).toBeGreaterThanOrEqual(0)
    expect(toolbar.y).toBeGreaterThanOrEqual(0)
    expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(667)
    expect(toolbar.y + toolbar.height).toBeLessThanOrEqual(375)
  }
})

test('wide mobile landscape keeps player names clear of the center controls', async ({ page }) => {
  await page.setViewportSize({ width: 915, height: 320 })
  await startGame(page, 6)
  await expectNoPageOverflow(page)

  await page.getByRole('button', { name: 'Open details for Player 2' }).click()
  await page.getByRole('button', { name: 'Take monarch' }).click()
  await page.getByRole('button', { name: 'Take initiative' }).click()
  const poison = page.locator('section').filter({ hasText: 'Poison (10 is lethal)' })
  await poison.getByRole('button', { name: /Increase poison/ }).click()
  await page.getByRole('button', { name: 'Close' }).click()

  const middleTopPlayer = page.locator('[data-player-id="1"]')
  await middleTopPlayer.getByRole('button', { name: 'Assign commander damage' }).click()
  await page.getByRole('button', { name: /Add one commander damage from Commander - Player 1/ }).click()
  await page.keyboard.press('Escape')

  const toolbar = await page.getByRole('toolbar', { name: 'Game controls' }).boundingBox()
  expect(toolbar).not.toBeNull()

  const names = page.locator('[data-player-name]')
  await expect(names).toHaveCount(6)

  if (toolbar) {
    for (const name of await names.all()) {
      await expect(name).toBeVisible()
      const nameBox = await name.boundingBox()
      expect(nameBox).not.toBeNull()

      if (nameBox) {
        expect(nameBox.height).toBeGreaterThanOrEqual(20)
        const overlapsToolbar = !(
          nameBox.x + nameBox.width <= toolbar.x ||
          nameBox.x >= toolbar.x + toolbar.width ||
          nameBox.y + nameBox.height <= toolbar.y ||
          nameBox.y >= toolbar.y + toolbar.height
        )
        expect(overlapsToolbar).toBe(false)
      }
    }

    const lifeRows = page.locator('[data-life-row]')
    await expect(lifeRows).toHaveCount(6)
    for (const lifeRow of await lifeRows.all()) {
      const lifeBox = await lifeRow.boundingBox()
      expect(lifeBox).not.toBeNull()

      if (lifeBox) {
        const overlapsToolbar = !(
          lifeBox.x + lifeBox.width <= toolbar.x ||
          lifeBox.x >= toolbar.x + toolbar.width ||
          lifeBox.y + lifeBox.height <= toolbar.y ||
          lifeBox.y >= toolbar.y + toolbar.height
        )
        expect(overlapsToolbar).toBe(false)
      }
    }
  }

  const statusRow = middleTopPlayer.locator('[data-player-status]')
  await page.screenshot({ path: test.info().outputPath('landscape-status.png'), scale: 'css' })
  const statusBox = await statusRow.boundingBox()
  expect(statusBox).not.toBeNull()
  const statusChips = statusRow.locator('.status-chip')
  await expect(statusChips).toHaveCount(4)

  if (statusBox) {
    for (const chip of await statusChips.all()) {
      const chipBox = await chip.boundingBox()
      expect(chipBox).not.toBeNull()
      if (chipBox) {
        expect(chipBox.y).toBeGreaterThanOrEqual(statusBox.y - 1)
        expect(chipBox.y + chipBox.height).toBeLessThanOrEqual(statusBox.y + statusBox.height + 1)
      }
    }
  }
})
