import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('viewport accessibility', () => {
  it('retains safe-area support without disabling user zoom', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
    const viewport = html.match(/<meta\s+name="viewport"\s+content="([^"]+)"/i)?.[1]
    expect(viewport).toBeDefined()
    const directives = new Map(viewport!.split(',').map(directive => {
      const [name, value] = directive.trim().split('=')
      return [name, value]
    }))
    expect(directives.get('width')).toBe('device-width')
    expect(directives.get('initial-scale')).toBe('1.0')
    expect(directives.get('viewport-fit')).toBe('cover')
    expect(directives.has('user-scalable')).toBe(false)
    expect(directives.has('maximum-scale')).toBe(false)
  })
})
