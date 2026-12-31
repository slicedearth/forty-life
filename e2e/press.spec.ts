import { expect, test, type Locator } from '@playwright/test'
import { build } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { startGame } from './helpers.js'

test('life buttons support semantic keyboard clicks exactly once', async ({ page }) => {
  await startGame(page, 2)
  const life = page.locator('[data-player-id="0"] [data-life-total]')
  const decrease = page.getByRole('button', { name: "Decrease Player 1's life" })
  await decrease.focus()
  await decrease.press('Enter')
  await expect(life).toHaveText('39')
  await decrease.press('Space')
  await expect(life).toHaveText('38')
  await decrease.click()
  await expect(life).toHaveText('37')
})

test('a held press survives individual game updates but never a new game', async ({ page }) => {
  await startGame(page, 2)
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'))
  const life = page.locator('[data-player-id="0"] [data-life-total]')
  const decrease = page.getByRole('button', { name: "Decrease Player 1's life" })
  await decrease.evaluate(button => (button as HTMLButtonElement).click())
  await expect(life).toHaveText('39')
  await decrease.hover()
  await page.mouse.down()
  await page.clock.runFor(750)
  await expect(life).toHaveText('24')
  await page.mouse.up()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(life).toHaveText('29')
  await decrease.hover()
  await page.mouse.down()
  await page.clock.runFor(450)
  await page.getByRole('button', { name: 'Game menu' }).evaluate(button => (button as HTMLButtonElement).click())
  await page.getByRole('button', { name: 'New game' }).evaluate(button => (button as HTMLButtonElement).click())
  await page.mouse.up()
  await page.getByRole('dialog', { name: 'Start a new game?' }).getByRole('button', { name: 'New game' }).click()
  await page.getByRole('button', { name: 'Start game' }).click()
  await page.clock.runFor(2000)
  await expect(life).toHaveText('40')
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
})

test('signed four-digit life totals fit all six counters at 320px', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await startGame(page, 6)
  const saved = await page.evaluate(() => {
    const raw = localStorage.getItem('mtg-life-counter')
    if (!raw) throw new Error('Missing saved game')
    const state = JSON.parse(raw)
    for (const [index, player] of state.players.entries()) player.life = index % 2 ? 9999 : -9999
    return state
  })
  await page.addInitScript(state => localStorage.setItem('mtg-life-counter', JSON.stringify(state)), saved)
  await page.reload()
  await expect(page.locator('[data-life-total]')).toHaveCount(6)
  await expect(page.locator('[data-life-total]').first()).toHaveText('-9999')
  const geometry = await page.locator('[data-life-row]').evaluateAll(rows => rows.map(row => {
    const life = row.querySelector('[data-life-total]')!
    const text = document.createRange()
    text.selectNodeContents(life)
    const bounds = text.getBoundingClientRect()
    const cell = row.closest('[data-player-id]')!.getBoundingClientRect()
    const [minus, , plus] = [...row.children].map(child => child.getBoundingClientRect())
    if (Math.abs(minus.top-plus.top)>Math.abs(minus.left-plus.left)) {
      return { textLeft:bounds.top, textRight:bounds.bottom, cellLeft:cell.top, cellRight:cell.bottom,
        minusLeft:minus.top, minusRight:minus.bottom, plusLeft:plus.top, plusRight:plus.bottom }
    }
    return { textLeft: bounds.left, textRight: bounds.right, cellLeft: cell.left, cellRight: cell.right,
      minusLeft: minus.left, minusRight: minus.right, plusLeft: plus.left, plusRight: plus.right }
  }))
  for (const box of geometry) {
    expect(box.textLeft).toBeGreaterThanOrEqual(box.cellLeft + 4)
    expect(box.textRight).toBeLessThanOrEqual(box.cellRight - 4)
    // Rotated players reverse the visual order of the two icon columns.
    const leftIconRight = box.minusLeft < box.plusLeft ? box.minusRight : box.plusRight
    const rightIconLeft = box.minusLeft < box.plusLeft ? box.plusLeft : box.minusLeft
    expect(box.textLeft).toBeGreaterThanOrEqual(leftIconRight - 0.5)
    expect(box.textRight).toBeLessThanOrEqual(rightIconLeft + 0.5)
  }
  await page.screenshot({ path: testInfo.outputPath('life-320-six-player.png') })
})

// Bundle an in-memory fixture so lifecycle and nesting tests do not depend on App.
test.describe('isolated press and modal lifecycle', () => {
  test.describe.configure({ mode: 'default' })
  let html: string

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    const entry = '\0virtual:press-entry'
    const fixture = `${process.cwd()}/e2e/press-fixture.svelte`
    const result = await build({
      configFile: false,
      logLevel: 'silent',
      plugins: [
        {
          name: 'press-fixture',
          resolveId(id) {
            if (id === 'virtual:press-entry') return entry
            if (id === 'virtual:press-fixture.svelte') return fixture
          },
          load(id) {
            if (id === entry) return `
              import { mount } from 'svelte';
              import Fixture from 'virtual:press-fixture.svelte';
              import ${JSON.stringify(`${process.cwd()}/src/app.css`)};
              mount(Fixture, { target: document.getElementById('app') });
            `
            if (id === fixture) return `
              <script lang="ts">
                import PlayerCounter from ${JSON.stringify(`${process.cwd()}/src/lib/PlayerCounter.svelte`)};
                import Modal from ${JSON.stringify(`${process.cwd()}/src/lib/Modal.svelte`)};
                import ConfirmDialog from ${JSON.stringify(`${process.cwd()}/src/lib/ConfirmDialog.svelte`)};
                let disabled = $state(false);
                let key = $state('session-1');
                let mounted = $state(true);
                let outer = $state(false);
                let inner = $state(false);
                let closes = $state(0);
                let confirmed = $state(0);
                let operations = $state(0);
                let first = $state({ id: 0, name: 'Alice', color: '#b91c1c', life: 40, poison: 0,
                  commanderDamage: {}, legacyCommanderDamage: {}, commanders: [
                    { id: 'alice-a', ownerId: 0, controllerId: 1, art: null, tax: 2 },
                    { id: 'alice-b', ownerId: 0, controllerId: 0, art: null, tax: 4 }
                  ] });
                let second = $state({ id: 1, name: 'Bob', color: '#15803d', life: 40, poison: 0,
                  commanderDamage: {}, legacyCommanderDamage: {}, commanders: [
                    { id: 'bob-a', ownerId: 1, controllerId: 0, art: null, tax: 0 }
                  ] });
                let all = $derived([first, second]);
                function closeOuter() { closes++; outer = false; }
              </script>
              <div class="grid grid-cols-2 gap-2 p-2">
                <button onclick={() => key = key === 'session-1' ? 'session-2' : 'session-1'}>Change session</button>
                <button onclick={() => disabled = !disabled}>Toggle disabled</button>
                <button onclick={() => mounted = false}>Unmount counters</button>
                <button onclick={() => first.commanders = []}>Remove commanders</button>
                <button onclick={() => outer = true}>Open modal</button>
                <span data-closes>{closes}</span><span data-confirms>{confirmed}</span>
                <span data-operation-count>{operations}</span>
              </div>
              {#if mounted}
                <div class="grid grid-cols-1 gap-2 p-2">
                  <div style="height: 260px">
                    <PlayerCounter player={first} opponents={all} rotate={false} isMonarch={false} isInitiative={false}
                      interactionKey={key} {disabled} onChange={delta => { operations++; first.life += delta; }}
                      onQuickDamage={(id, delta) => { operations++; first.commanderDamage[id] = (first.commanderDamage[id] ?? 0) + delta; }}
                      onOpenDetail={() => outer = true} onOpenDamageMenu={() => outer = true} />
                  </div>
                  <div style="height: 260px">
                    <PlayerCounter player={second} opponents={all} rotate={true} isMonarch={false} isInitiative={false}
                      interactionKey={key} {disabled} onChange={delta => { operations++; second.life += delta; }}
                      onQuickDamage={(id, delta) => { operations++; second.commanderDamage[id] = (second.commanderDamage[id] ?? 0) + delta; }}
                      onOpenDetail={() => outer = true} onOpenDamageMenu={() => outer = true} />
                  </div>
                </div>
              {/if}
              {#if outer}
                <Modal title="Outer modal" description="Rotated content" rotate={true} onClose={closeOuter}>
                  <input aria-label="Outer input" />
                  <button onclick={() => inner = true}>Open nested confirmation</button>
                  <div style="height: 450px"></div>
                  <button>Last outer action</button>
                </Modal>
              {/if}
              {#if inner}
                <ConfirmDialog title="Nested confirmation" message="Confirm this action?" confirmLabel="Confirm"
                  onCancel={() => inner = false} onConfirm={() => { confirmed++; inner = false; }} />
              {/if}
            `
          },
        },
        svelte(),
        tailwindcss(),
      ],
      build: { write: false, rollupOptions: { input: 'virtual:press-entry' } },
    })
    if (Array.isArray(result) || !('output' in result)) throw new Error('Expected one fixture bundle')
    const js = result.output.filter(item => item.type === 'chunk').map(item => item.code).join('\n')
    const css = result.output.flatMap(item => item.type === 'asset' && item.fileName.endsWith('.css')
      ? [String(item.source)] : []).join('\n')
    html = `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="app"></div><script type="module">${js}</script></body></html>`
  })

  test.beforeEach(async ({ page }) => {
    await page.route('**/press-fixture', route => route.fulfill({ contentType: 'text/html', body: html }))
    await page.goto('/press-fixture')
    await expect(page.getByRole('button', { name: "Increase Alice's life" })).toBeVisible()
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'))
  })

  async function point(locator: Locator, id: number) {
    const box = await locator.boundingBox()
    if (!box) throw new Error('Missing press target')
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, id }
  }

  test('real multi-touch rejects the second life pointer without losing the first owner', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP multi-touch injection is Chromium-only')
    const cdp = await context.newCDPSession(page)
    const decrease = await point(page.getByRole('button', { name: "Decrease Alice's life" }), 1)
    const increase = await point(page.getByRole('button', { name: "Increase Alice's life" }), 2)
    const life = page.locator('[data-player-id="0"] [data-life-total]')
    await page.evaluate(() => document.addEventListener('pointerup', event => {
      document.body.dataset.released = (event.target as HTMLElement).getAttribute('aria-label')!
    }, true))
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [decrease] })
    await page.clock.runFor(100)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [decrease, increase] })
    await page.clock.runFor(460)
    await expect(life).toHaveText('35')
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [increase] })
    await expect(page.locator('body')).toHaveAttribute('data-released', "Increase Alice's life")
    await page.clock.runFor(40)
    await expect(life).toHaveText('30')
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.clock.runFor(1000)
    await expect(life).toHaveText('30')
  })

  test('real multi-touch keeps different players independent, including rotated controls', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP multi-touch injection is Chromium-only')
    const cdp = await context.newCDPSession(page)
    const first = await point(page.getByRole('button', { name: "Decrease Alice's life" }), 1)
    const second = await point(page.getByRole('button', { name: "Increase Bob's life" }), 2)
    const lifeA = page.locator('[data-player-id="0"] [data-life-total]')
    const lifeB = page.locator('[data-player-id="1"] [data-life-total]')
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first, second] })
    await page.clock.runFor(600)
    await expect(lifeA).toHaveText('30')
    await expect(lifeB).toHaveText('50')
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [first] })
    await page.clock.runFor(150)
    await expect(lifeA).toHaveText('30')
    await expect(lifeB).toHaveText('55')
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.clock.runFor(1000)
    await expect(lifeB).toHaveText('55')
  })

  test('two touches on one commander pip stop at release without an orphan repeat', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP multi-touch injection is Chromium-only')
    const cdp = await context.newCDPSession(page)
    const pip = page.locator('[data-player-id="0"]').getByRole('button', { name: /Deal commander damage from Bob/ })
    const first = await point(pip, 1)
    const second = { ...first, x: first.x + 4, id: 2 }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first] })
    await page.clock.runFor(100)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first, second] })
    await page.clock.runFor(510)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.clock.runFor(2000)
    await expect(pip).toHaveText('10')
    await expect(page.locator('[data-operation-count]')).toHaveText('2')
  })

  test('session, disabled, blur, lost capture, and teardown cancel active holds', async ({ page }) => {
    const increase = page.getByRole('button', { name: "Increase Alice's life" })
    const life = page.locator('[data-player-id="0"] [data-life-total]')
    for (const boundary of ['session', 'disabled', 'blur', 'capture', 'visibility', 'pointerleave', 'pointercancel']) {
      const location = await point(increase, 1)
      await page.mouse.move(location.x, location.y)
      await page.mouse.down()
      await page.clock.runFor(450)
      const afterHold = await life.textContent()
      if (boundary === 'session') await page.getByRole('button', { name: 'Change session' }).evaluate(button => (button as HTMLButtonElement).click())
      if (boundary === 'disabled') await page.getByRole('button', { name: 'Toggle disabled' }).evaluate(button => (button as HTMLButtonElement).click())
      if (boundary === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')))
      if (boundary === 'pointerleave' || boundary === 'pointercancel') {
        await increase.dispatchEvent(boundary, { pointerId: 1 })
        await expect(life).not.toHaveClass(/life-increase/)
      }
      if (boundary === 'capture') {
        // Capture is pending until a subsequent pointer event is processed.
        await page.mouse.move(location.x + 1, location.y)
        await increase.evaluate(button => {
          button.addEventListener('lostpointercapture', () => button.setAttribute('data-lost', 'yes'), { once: true })
          button.releasePointerCapture(1)
        })
        await page.mouse.move(location.x + 2, location.y)
        await expect(increase).toHaveAttribute('data-lost', 'yes')
      }
      if (boundary === 'visibility') await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await page.clock.runFor(1000)
      await page.mouse.up()
      await expect(life).toHaveText(afterHold!)
      if (boundary === 'disabled') await page.getByRole('button', { name: 'Toggle disabled' }).click()
      if (boundary === 'visibility') {
        await page.mouse.down()
        await page.clock.runFor(1000)
        await page.mouse.up()
        await expect(life).toHaveText(afterHold!)
        await page.evaluate(() => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
          document.dispatchEvent(new Event('visibilitychange'))
        })
      }
    }
    const location = await point(increase, 1)
    await page.mouse.move(location.x, location.y)
    await page.mouse.down()
    const operations = await page.locator('[data-operation-count]').textContent()
    await page.getByRole('button', { name: 'Unmount counters' }).evaluate(button => (button as HTMLButtonElement).click())
    await page.clock.runFor(2000)
    await page.mouse.up()
    await expect(life).toHaveCount(0)
    await expect(page.locator('[data-operation-count]')).toHaveText(operations!)
  })

  test('self and partner commander pips use stable identity and semantic clicks', async ({ page }) => {
    const player = page.locator('[data-player-id="0"]')
    const first = player.getByRole('button', { name: 'Deal commander damage from Alice: Commander (1)', exact: true })
    const second = player.getByRole('button', { name: 'Deal commander damage from Alice: Commander (2)', exact: true })
    await first.focus()
    await first.press('Enter')
    await expect(first).toHaveText('1')
    await second.focus()
    await second.press('Space')
    await second.click()
    await expect(second).toHaveText('2')
    await expect(first).toHaveText('1')
    const location = await point(first, 1)
    await page.mouse.move(location.x, location.y)
    await page.mouse.down()
    await page.clock.runFor(450)
    await expect(first).toHaveText('6')
    await page.getByRole('button', { name: 'Remove commanders' }).evaluate(button => (button as HTMLButtonElement).click())
    const operations = await page.locator('[data-operation-count]').textContent()
    await page.clock.runFor(2000)
    await page.mouse.up()
    await expect(first).toHaveCount(0)
    await expect(page.locator('[data-operation-count]')).toHaveText(operations!)
    await expect(player.getByRole('button', { name: 'Deal commander damage from Bob: Commander (1)' })).toBeVisible()
  })

  test('native nested dialogs trap focus, close only the top dialog, and restore focus', async ({ page }) => {
    const opener = page.getByRole('button', { name: 'Open modal', exact: true })
    await opener.press('Enter')
    const outer = page.getByRole('dialog', { name: 'Outer modal' })
    await expect(outer).toBeVisible()
    await expect(outer).toHaveAttribute('aria-describedby', /.+-description/)
    await expect(outer.locator('.modal-content')).toHaveCSS('transform', 'matrix(-1, 0, 0, -1, 0, 0)')
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeFocused()
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab')
      expect(await outer.evaluate(dialog => dialog.contains(document.activeElement))).toBe(true)
    }
    const nestedOpener = outer.getByRole('button', { name: 'Open nested confirmation' })
    await nestedOpener.press('Enter')
    const inner = page.getByRole('dialog', { name: 'Nested confirmation' })
    await expect(inner.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
    const ids = await page.locator('dialog').evaluateAll(dialogs => dialogs.map(dialog => dialog.getAttribute('aria-labelledby')))
    expect(new Set(ids).size).toBe(2)
    await page.keyboard.press('Escape')
    await expect(inner).toHaveCount(0)
    await expect(outer).toBeVisible()
    await expect(nestedOpener).toBeFocused()
    await expect(page.locator('[data-closes]')).toHaveText('0')
    await page.keyboard.press('Escape')
    await expect(outer).toHaveCount(0)
    await expect(opener).toBeFocused()
    await expect(page.locator('[data-closes]')).toHaveText('1')
    await expect(page.locator('[data-confirms]')).toHaveText('0')
  })

  test('rotated modal backdrop ignores inside-to-outside drags and closes once', async ({ page }) => {
    const opener = page.getByRole('button', { name: 'Open modal', exact: true })
    await opener.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Outer modal' })
    const box = await dialog.boundingBox()
    if (!box) throw new Error('Missing dialog bounds')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(2, 2)
    await page.mouse.up()
    await expect(dialog).toBeVisible()
    await expect(page.locator('[data-closes]')).toHaveText('0')
    await page.mouse.click(2, 2)
    await expect(dialog).toHaveCount(0)
    await expect(opener).toBeFocused()
    await expect(page.locator('[data-closes]')).toHaveText('1')
  })
})
