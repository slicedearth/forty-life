import { MAX_BACKUP_BYTES, parseBackup } from './backup'
import { requestHaptic } from './feedback'
import type { TableOptions } from './layout'
import { createWakeLockManager } from './wake-lock'

export function inNativeShell(host: object) {
  if (!('Capacitor' in host)) return false
  const runtime = host.Capacitor
  return (
    !!runtime &&
    typeof runtime === 'object' &&
    'isNativePlatform' in runtime &&
    typeof runtime.isNativePlatform === 'function' &&
    runtime.isNativePlatform() === true
  )
}

export function feedback(mode: TableOptions['haptics'], duration = 8) {
  return mode !== 'off' && requestHaptic(mode === 'strong' ? duration * 2 : duration)
}

export function screenLock() {
  return createWakeLockManager(() => navigator.wakeLock.request('screen'))
}

export function canEnterFullscreen() {
  return document.fullscreenEnabled &&
    typeof document.documentElement.requestFullscreen === 'function' &&
    typeof document.exitFullscreen === 'function'
}

export async function enterFullscreen() {
  // The document root survives the transition from setup to the live table.
  await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
}

export function tryMobileFullscreen() {
  if (document.fullscreenElement || !canEnterFullscreen()) return
  if (!window.matchMedia('(pointer: coarse) and (hover: none)').matches) return
  // Stay in the Start game gesture. A rejected request must not interrupt play.
  void enterFullscreen().catch(() => {})
}

export function downloadFile(json: string, filename: string) {
  const link = document.createElement('a')
  if (!('download' in link)) throw new Error('Download unavailable')
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
  try {
    link.href = url
    link.download = filename
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

export async function readBackup(file: Pick<File, 'size' | 'text'>) {
  if (file.size > MAX_BACKUP_BYTES) return null
  return parseBackup(await file.text())
}
