import { expect, test } from '@playwright/test'
import { openSetup } from './helpers.js'

test('publishes install metadata and required icons', async ({ page, request }) => {
  const response = await page.goto('/')
  const headers = response!.headers()
  expect(headers['content-security-policy']).toContain("script-src 'self'")
  expect(headers['x-content-type-options']).toBe('nosniff')
  expect(headers['x-frame-options']).toBe('DENY')
  await expect(page.getByRole('heading', { name: 'Set up your game' })).toBeVisible()

  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
  const manifestResponse = await request.get('/manifest.webmanifest')
  expect(manifestResponse.ok()).toBe(true)
  const manifest = await manifestResponse.json()
  expect(manifest).toMatchObject({ display: 'standalone', start_url: '/' })
  const mask = manifest.icons.find((icon:{purpose:string}) => icon.purpose==='maskable')
  expect(mask).toMatchObject({sizes:'512x512',type:'image/png'})
  const pixels = await page.evaluate(async src => {
    const icon = new Image()
    icon.src=src
    await icon.decode()
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=512
    const ctx=canvas.getContext('2d')!
    ctx.drawImage(icon,0,0)
    const data=ctx.getImageData(0,0,512,512).data
    let visible=0, outside=0
    for(let i=0;i<data.length;i+=4) {
      if(data[i]<48) continue
      visible++
      const p=i/4
      if(Math.hypot(p%512-256, Math.floor(p/512)-256)>204.8) outside++
    }
    return {visible,outside}
  },mask.src)
  expect(pixels.visible).toBeGreaterThan(30000)
  expect(pixels.outside).toBe(0)
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(
    expect.arrayContaining(['192x192', '512x512'])
  )
})

test('serves the app shell offline after service-worker activation', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright service-worker inspection is Chromium-only')
  await openSetup(page)

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (navigator.serviceWorker.controller) return
    await new Promise<void>(resolve => {
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true })
    })
  })

  await context.setOffline(true)
  try {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('heading', { name: 'Set up your game' })).toBeVisible()
    const icons = await page.evaluate(async () => {
      const manifest = await (await fetch('/manifest.webmanifest')).json()
      const sizes = []
      for (const path of ['/icons/icon.svg','/icons/apple-touch-icon.png']) {
        if (!(await fetch(path)).ok) throw new Error('Offline icon missing: '+path)
      }
      for (const icon of manifest.icons) {
        const image = new Image()
        image.src = icon.src
        await image.decode()
        sizes.push(image.naturalWidth)
      }
      return sizes
    })
    expect(icons).toEqual([192, 512, 512])
  } finally {
    await context.setOffline(false)
  }
})
