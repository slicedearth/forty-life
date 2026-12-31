import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Script } from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'
import { finaliseOfflineRelease } from '../vite.config.js'

const directories: string[] = []
afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

async function output(chunk = 'export default 1') {
  const directory = await mkdtemp(join(tmpdir(), 'forty-life-build-'))
  directories.push(directory)
  await mkdir(join(directory, 'assets'))
  await mkdir(join(directory, 'icons'))
  await Promise.all([
    writeFile(join(directory, 'index.html'), '<html><head></head><body><script src="/assets/main-123.js"></script></body></html>'),
    writeFile(join(directory, 'manifest.webmanifest'), '{}'),
    writeFile(join(directory, 'assets/main-123.js'), 'import("./lazy-456.js")'),
    writeFile(join(directory, 'assets/lazy-456.js'), chunk),
    writeFile(join(directory, 'icons/icon.svg'), '<svg/>'),
    writeFile(join(directory, '_headers'), 'not a shell asset'),
  ])
  return directory
}

describe('production offline manifest', () => {
  it('emits a standalone classic worker in a fresh build and replaces stale output', async () => {
    const fresh = await output()
    const stale = await output()
    await writeFile(join(stale, 'sw.js'), 'stale worker')
    const first = await finaliseOfflineRelease(fresh)
    const second = await finaliseOfflineRelease(stale)
    const script = await readFile(join(fresh, 'sw.js'), 'utf8')
    expect(() => new Script(script)).not.toThrow()
    expect(script).toContain('precacheAppShell')
    expect(second.release).toBe(first.release)
    expect(await readFile(join(stale, 'sw.js'), 'utf8')).toBe(script)
  })

  it('hashes all shell bytes and tags HTML with the matching release', async () => {
    const directory = await output()
    const { release, manifest } = await finaliseOfflineRelease(directory)
    expect(manifest.map(entry => entry.path)).toEqual(['/', '/assets/lazy-456.js', '/assets/main-123.js', '/icons/icon.svg', '/manifest.webmanifest'])
    for (const entry of manifest) {
      const body = await readFile(join(directory, entry.path === '/' ? 'index.html' : entry.path.slice(1)))
      expect(entry.sha256).toBe(createHash('sha256').update(body).digest('hex'))
    }
    expect(await readFile(join(directory, 'index.html'), 'utf8')).toContain(`content="${release}"`)
    const worker = await readFile(join(directory, 'sw.js'), 'utf8')
    expect(worker).toContain(`const RELEASE_ID = "${release}"`)
    expect(worker).toContain(JSON.stringify(manifest))
  })

  it('changes worker bytes for an unlinked chunk upgrade with unchanged source worker', async () => {
    const a = await output('export default "a"')
    const b = await output('export default "b"')
    const first = await finaliseOfflineRelease(a)
    const second = await finaliseOfflineRelease(b)
    expect(first.release).not.toBe(second.release)
    expect(await readFile(join(a, 'sw.js'), 'utf8')).not.toBe(await readFile(join(b, 'sw.js'), 'utf8'))
    const identical = await output('export default "a"')
    expect((await finaliseOfflineRelease(identical)).release).toBe(first.release)
  })

  it('fails a build without a usable shell or HTML release tag insertion point', async () => {
    const directory = await output()
    await rm(join(directory, 'index.html'))
    await expect(finaliseOfflineRelease(directory)).rejects.toThrow('Missing index.html')
    await writeFile(join(directory, 'index.html'), '<html></html>')
    await expect(finaliseOfflineRelease(directory)).rejects.toThrow('Missing HTML release tag insertion point')
  })

  it('keeps mutable icon caching revalidatable in both production header declarations', async () => {
    const headers = await readFile(new URL('../public/_headers', import.meta.url), 'utf8')
    const netlify = await readFile(new URL('../netlify.toml', import.meta.url), 'utf8')
    expect(headers).toMatch(/\/icons\/\*\s+Cache-Control: public, max-age=0, must-revalidate/)
    expect(netlify).toMatch(/for = "\/icons\/\*"\s+\[headers.values\]\s+Cache-Control = "public, max-age=0, must-revalidate"/)
    expect(headers).not.toContain('immutable')
    expect(netlify).not.toContain('immutable')
  })
})
