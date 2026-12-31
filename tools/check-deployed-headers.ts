import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { headersForPath, parseHeaderRules } from './local-header-server.ts'

const paths = ['/', '/sw.js', '/manifest.webmanifest', '/icons/icon.svg']

/** Explicitly invoked only; HEAD requests verify response values, not browser enforcement. */
export async function checkDeployedHeaders(url: string, {
  headerFile = new URL('../public/_headers', import.meta.url),
  fetchResponse = fetch,
}: {
  headerFile?: string | URL
  fetchResponse?: typeof fetch
} = {}) {
  const origin = new URL(url)
  if (origin.protocol !== 'https:' || origin.username || origin.password
    || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('Expected an HTTPS site origin without credentials, path, query, or fragment')
  }
  const rules = parseHeaderRules(await readFile(headerFile, 'utf8'))
  const results = []
  for (const pathname of paths) {
    const failures: string[] = []
    try {
      const response = await fetchResponse(new URL(pathname, origin), {
        method: 'HEAD',
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
      })
      if (!response.ok) failures.push(`HTTP ${response.status}`)
      for (const [name, expected] of headersForPath(rules, pathname)) {
        const actual = response.headers.get(name)
        if (actual !== expected) failures.push(`${name}: expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`)
      }
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error))
    }
    results.push({ path: pathname, failures })
  }
  return results
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 4 || process.argv[2] !== '--url') {
    console.error('Usage: node tools/check-deployed-headers.ts --url https://your-site-origin')
    process.exitCode = 1
  } else {
    try {
      const results = await checkDeployedHeaders(process.argv[3])
      for (const { path, failures } of results) {
        console.log(`${failures.length ? 'FAIL' : 'PASS'} ${path}`)
        for (const failure of failures) console.log(`  ${failure}`)
      }
      process.exitCode = results.some(result => result.failures.length) ? 1 : 0
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error))
      process.exitCode = 1
    }
  }
}
