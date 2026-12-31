import { readFile } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import { checkDeployedHeaders } from '../tools/check-deployed-headers.ts'
import { headersForPath, parseHeaderRules } from '../tools/local-header-server.ts'

const site = 'https://deployment.invalid'

describe('opt-in deployed header check (mocked network only)', () => {
  it('makes four bounded HEAD requests to the supplied origin using the current policy', async () => {
    const rules = parseHeaderRules(await readFile(new URL('../public/_headers', import.meta.url), 'utf8'))
    const fetchResponse = vi.fn(async (request: RequestInfo | URL, _options?: RequestInit) => new Response(null, {
      headers: Object.fromEntries(headersForPath(rules, new URL(request instanceof Request ? request.url : request).pathname)),
    }))
    const results = await checkDeployedHeaders(site, { fetchResponse })
    expect(results.map(result => result.path)).toEqual(['/', '/sw.js', '/manifest.webmanifest', '/icons/icon.svg'])
    expect(results.every(result => result.failures.length === 0)).toBe(true)
    expect(fetchResponse).toHaveBeenCalledTimes(4)
    for (const [url, options] of fetchResponse.mock.calls) {
      expect(url).toBeInstanceOf(URL)
      expect(String(url)).toMatch(/^https:\/\/deployment\.invalid\//)
      expect(options?.method).toBe('HEAD')
      expect(options?.redirect).toBe('error')
      expect(options?.signal).toBeInstanceOf(AbortSignal)
    }
  })

  it('reports missing and mismatched headers without treating HTTP success as policy success', async () => {
    const fetchResponse = vi.fn(async () => new Response(null, {
      headers: { 'X-Frame-Options': 'SAMEORIGIN' },
    }))
    const results = await checkDeployedHeaders(site, { fetchResponse })
    expect(results[0].failures).toContain('x-frame-options: expected "DENY", received "SAMEORIGIN"')
    expect(results[0].failures.some(failure => failure.startsWith('content-security-policy:'))).toBe(true)
  })

  it('reports HTTP errors and request failures without retrying or following redirects', async () => {
    const fetchResponse = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 405 }))
      .mockRejectedValueOnce(new Error('redirect refused'))
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
    const results = await checkDeployedHeaders(site, { fetchResponse })
    expect(results[0].failures).toContain('HTTP 405')
    expect(results[1].failures).toEqual(['redirect refused'])
    expect(results[2].failures).toEqual(['timeout'])
    expect(results[3].failures).toContain('HTTP 404')
    expect(fetchResponse).toHaveBeenCalledTimes(4)
  })

  it.each([
    'http://deployment.invalid',
    'https://user:secret@deployment.invalid',
    'https://deployment.invalid/subpath',
    'https://deployment.invalid/?token=secret',
    'https://deployment.invalid/#fragment',
    'not a URL',
  ])('rejects unsuitable target %s before any request', async url => {
    const fetchResponse = vi.fn()
    await expect(checkDeployedHeaders(url, { fetchResponse })).rejects.toThrow()
    expect(fetchResponse).not.toHaveBeenCalled()
  })
})
