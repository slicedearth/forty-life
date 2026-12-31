import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseHeaderRules, startLocalHeaderServer } from '../tools/local-header-server.ts'

describe('loopback header audit harness', () => {
  let directory: string
  let running: Awaited<ReturnType<typeof startLocalHeaderServer>>

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'forty-life-headers-'))
    const root = join(directory, 'site')
    await mkdir(join(root, 'icons'), { recursive: true })
    await writeFile(join(root, 'index.html'), '<!doctype html><title>Header fixture</title>')
    await writeFile(join(root, 'sw.js'), '// offline fixture')
    await writeFile(join(root, 'manifest.webmanifest'), '{}')
    await writeFile(join(root, 'icons', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    await writeFile(join(directory, 'outside.txt'), 'not public')
    await symlink(join(directory, 'outside.txt'), join(root, 'escape.txt'))
    running = await startLocalHeaderServer({
      root,
      headerFile: new URL('../public/_headers', import.meta.url),
    })
  })

  afterAll(async () => {
    await running?.close()
    if (directory) await rm(directory, { recursive: true, force: true })
  })

  it('applies the real header file to loopback HTTP responses', async () => {
    expect(running.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    const response = await fetch(running.url)
    const source = await readFile(new URL('../public/_headers', import.meta.url), 'utf8')
    for (const [name, value] of parseHeaderRules(source)[0].headers) {
      expect(response.headers.get(name)).toBe(value)
    }
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(response.headers.get('permissions-policy')).toContain('screen-wake-lock=(self)')
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(await response.text()).toContain('Header fixture')
  })

  it('merges service-worker-specific headers with the global policy', async () => {
    const response = await fetch(`${running.url}/sw.js`)
    expect(response.headers.get('cache-control')).toBe('no-cache')
    expect(response.headers.get('service-worker-allowed')).toBe('/')
    expect(response.headers.get('content-security-policy')).toContain("script-src 'self'")
    expect(response.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
  })

  it('applies manifest and icon rules without leaking them to the root', async () => {
    const manifest = await fetch(`${running.url}/manifest.webmanifest`)
    const icon = await fetch(`${running.url}/icons/icon.svg`)
    const root = await fetch(running.url)
    const rules = parseHeaderRules(await readFile(new URL('../public/_headers', import.meta.url), 'utf8'))
    expect(manifest.headers.get('cache-control')).toBe('public, max-age=3600')
    expect(manifest.headers.get('content-type')).toBe('application/manifest+json')
    expect(icon.headers.get('cache-control')).toBe(
      rules.find(rule => rule.path === '/icons/*')!.headers.get('cache-control')
    )
    expect(root.headers.get('cache-control')).toBeNull()
  })

  it('returns headers but no body for HEAD and rejects write methods', async () => {
    const head = await fetch(running.url, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('content-length')).not.toBe('0')
    expect(await head.text()).toBe('')
    const post = await fetch(running.url, { method: 'POST' })
    expect(post.status).toBe(405)
    expect(post.headers.get('allow')).toBe('GET, HEAD')
  })

  it('does not serve missing files, malformed paths, traversal, or out-of-root symlinks', async () => {
    for (const path of ['/missing.js', '/escape.txt', '/..%2foutside.txt']) {
      expect((await fetch(`${running.url}${path}`)).status).toBe(404)
    }
    expect((await fetch(`${running.url}/%zz`)).status).toBe(400)
  })

  it('fails loudly on unsupported header grammar', () => {
    expect(() => parseHeaderRules('/cards/:id\n  X-Test: value')).toThrow('Unsupported header path')
    expect(() => parseHeaderRules('  X-Test: value')).toThrow('Invalid header rule')
    expect(() => parseHeaderRules('/*\n  broken')).toThrow('Invalid header rule')
  })
})
