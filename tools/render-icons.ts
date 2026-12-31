// Rasterise the hand-drawn mark with the project's installed browser, without a server.
import { chromium } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const directory = new URL('../public/icons/', import.meta.url)
const source = await readFile(new URL('icon.svg', directory), 'utf8')
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ offline: true, deviceScaleFactor: 1 })
  for (const [filename, size, scale] of [
    ['icon-512.png', 512, 0.82],
    ['icon-192.png', 192, 0.82],
    ['apple-touch-icon.png', 180, 0.82],
    ['maskable-512.png', 512, 0.65],
  ] as const) {
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(
      `<style>body{margin:0;display:grid;place-items:center;height:100vh;background:#101112}svg{width:${scale * 100}%}</style>${source}`
    )
    await page.screenshot({ path: fileURLToPath(new URL(filename, directory)) })
  }
} finally {
  await browser.close()
}
