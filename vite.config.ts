import { defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transformWithOxc, type Plugin, type ResolvedConfig } from 'vite'

const workerPath = fileURLToPath(new URL('./worker/sw.ts', import.meta.url))

// Keep /sw.js standalone: an installing worker cannot rely on the next release's chunks.
export async function compileWorker() {
  const { code } = await transformWithOxc(await readFile(workerPath, 'utf8'), workerPath, {
    sourceType: 'script',
    target: 'es2022',
    sourcemap: false,
  })
  return (release: string, manifest: { path: string; sha256: string }[]) =>
    `const RELEASE_ID = ${JSON.stringify(release)};\nconst SHELL_MANIFEST = ${JSON.stringify(manifest)};\n${code}`
}

export async function finaliseOfflineRelease(outputDir: string) {
  const files = new Map<string, Buffer>()
  async function collect(directory: string, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const relative = `${prefix}${entry.name}`
      if (entry.isDirectory()) await collect(join(directory, entry.name), `${relative}/`)
      else if (relative === 'index.html' || relative === 'manifest.webmanifest' || relative.startsWith('assets/') || relative.startsWith('icons/')) {
        files.set(`/${relative}`, await readFile(join(directory, entry.name)))
      }
    }
  }
  await collect(outputDir)
  const html = files.get('/index.html')
  if (!html) throw new Error('Missing index.html for offline release')
  if (!html.toString().includes('</head>')) throw new Error('Missing HTML release tag insertion point')
  const renderWorker = await compileWorker()
  const sorted = [...files].sort(([a], [b]) => a.localeCompare(b))
  const hash = createHash('sha256').update(renderWorker('', []))
  for (const [path, contents] of sorted) hash.update(path).update('\0').update(contents).update('\0')
  const release = hash.digest('hex')
  const taggedHtml = Buffer.from(html.toString().replace('</head>', `<meta name="forty-life-release" content="${release}" /></head>`))
  files.delete('/index.html')
  files.set('/', taggedHtml)
  const manifest = [...files].sort(([a], [b]) => a.localeCompare(b)).map(([path, contents]) => ({
    path, sha256: createHash('sha256').update(contents).digest('hex'),
  }))
  await writeFile(join(outputDir, 'index.html'), taggedHtml)
  await writeFile(join(outputDir, 'sw.js'), renderWorker(release, manifest))
  return { release, manifest }
}

function offlineReleasePlugin(): Plugin {
  let config: ResolvedConfig
  return {
    name: 'forty-life-offline-release',
    apply: 'build',
    buildStart() { this.addWatchFile(workerPath) },
    configResolved(resolved) { config = resolved },
    async closeBundle() { await finaliseOfflineRelease(resolve(config.root, config.build.outDir)) },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [svelte(), tailwindcss(), offlineReleasePlugin()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/lib/{game,actions,layout,security,scryfall,storage,feedback,numeric,press,wake-lock,persistence,backup}.ts'],
      reporter: ['text', 'html'],
      thresholds: {
        statements: 75,
        branches: 60,
        functions: 85,
        lines: 85,
      },
    },
  },
})
