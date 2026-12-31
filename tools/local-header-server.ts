import { readFile, realpath, stat } from 'node:fs/promises'
import { createServer, validateHeaderName, validateHeaderValue } from 'node:http'
import { extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

interface HeaderRule {
  path: string
  headers: Map<string, string>
}

// Only the exact paths and trailing wildcards used by this project's _headers are supported.
export function parseHeaderRules(text: string) {
  const rules: HeaderRule[] = []
  let rule: HeaderRule | undefined
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    if (!/^\s/.test(line)) {
      if (!/^\/[^\s:*]*(?:\*)?$/.test(line)) throw new Error(`Unsupported header path: ${line}`)
      rule = { path: line, headers: new Map() }
      rules.push(rule)
      continue
    }
    const header = line.trim().match(/^([^:]+):\s*(.*)$/)
    if (!rule || !header) throw new Error(`Invalid header rule: ${line}`)
    const name = header[1].toLowerCase()
    validateHeaderName(name)
    validateHeaderValue(name, header[2])
    rule.headers.set(name, header[2])
  }
  return rules
}

export function headersForPath(rules: HeaderRule[], pathname: string) {
  const headers = new Map<string, string>()
  for (const rule of rules) {
    const matches = rule.path.endsWith('*')
      ? pathname.startsWith(rule.path.slice(0, -1))
      : pathname === rule.path
    if (matches) for (const [name, value] of rule.headers) headers.set(name, value)
  }
  return headers
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}

export async function startLocalHeaderServer({ root, headerFile, port = 0 }: {
  root: string
  headerFile: string | URL
  port?: number
}) {
  const base = await realpath(root)
  const rules = parseHeaderRules(await readFile(headerFile, 'utf8'))
  const server = createServer(async (request, response) => {
    let pathname
    try {
      if (!request.url) throw new Error('Missing request URL')
      pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname)
      if (pathname.includes('\0')) throw new Error('Invalid path')
    } catch {
      response.writeHead(400).end()
      return
    }
    for (const [name, value] of headersForPath(rules, pathname)) response.setHeader(name, value)
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    try {
      const file = await realpath(resolve(base, `.${pathname === '/' ? '/index.html' : pathname}`))
      const location = relative(base, file)
      if (isAbsolute(location) || location === '..' || location.startsWith(`..${sep}`)) {
        response.writeHead(404).end()
        return
      }
      if (!(await stat(file)).isFile()) {
        response.writeHead(404).end()
        return
      }
      const body = await readFile(file)
      response.writeHead(200, {
        'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream',
        'Content-Length': body.length,
      })
      response.end(request.method === 'HEAD' ? undefined : body)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', rejectListen)
      resolveListen()
    })
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing local server address')
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolveClose, rejectClose) => {
      server.close(error => error ? rejectClose(error) : resolveClose())
      server.closeAllConnections()
    }),
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? 4175)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Expected a port from 1 to 65535')
  const running = await startLocalHeaderServer({ root: 'dist', headerFile: 'public/_headers', port })
  console.log(`Local header audit: ${running.url}`)
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await running.close() })
}
