export interface WakeLockHandle {
  readonly released: boolean
  release(): Promise<void>
  addEventListener(type: 'release', listener: () => void): void
  removeEventListener(type: 'release', listener: () => void): void
}

export type WakeLockRequest = () => Promise<WakeLockHandle>

export interface WakeLockManager {
  setActive(active: boolean): void
  setVisible(visible: boolean): void
  dispose(): void
  ensure(): Promise<void>
}

/** Starts inactive/hidden. Setters reconcile immediately; ensure retries a denied or browser-released lock. */
export function createWakeLockManager(request: WakeLockRequest): WakeLockManager {
  let active = false
  let visible = false
  let disposed = false
  let generation = 0
  let held: { handle: WakeLockHandle; onRelease: () => void } | null = null
  let pending: { generation: number; promise: Promise<void> } | null = null

  const wanted = () => active && visible && !disposed

  async function release(handle: WakeLockHandle): Promise<void> {
    try {
      if (!handle.released) await handle.release()
    } catch {
      // Browser denial and release failures must not interrupt a game or teardown.
    }
  }

  function dropHeld(): void {
    const previous = held
    held = null
    if (!previous) return
    previous.handle.removeEventListener('release', previous.onRelease)
    void release(previous.handle)
  }

  function ensure(): Promise<void> {
    if (!wanted()) return Promise.resolve()
    if (held?.handle.released) dropHeld()
    if (held) return Promise.resolve()
    if (pending?.generation === generation) return pending.promise

    const owner = generation
    const attempt = {
      generation: owner,
      promise: Promise.resolve().then(async () => {
        // State can change before this microtask even starts the browser request.
        if (!wanted() || owner !== generation) return
        try {
          const handle = await request()
          if (!wanted() || owner !== generation) {
            await release(handle)
            return
          }
          if (handle.released) return
          const acquired = {
            handle,
            onRelease: () => {
              handle.removeEventListener('release', acquired.onRelease)
              if (held === acquired) held = null
            },
          }
          held = acquired
          handle.addEventListener('release', acquired.onRelease)
        } catch {
          // No automatic retry: ensure or a later lifecycle update may try again.
        }
      }).finally(() => {
        if (pending === attempt) pending = null
      }),
    }
    pending = attempt
    return attempt.promise
  }

  function reconcile(): void {
    // Each transition invalidates ownership of every earlier asynchronous grant.
    generation += 1
    pending = null
    if (!wanted()) dropHeld()
    void ensure()
  }

  return {
    setActive(value) {
      if (disposed) return
      if (active === value) { void ensure(); return }
      active = value
      reconcile()
    },
    setVisible(value) {
      if (disposed) return
      if (visible === value) { void ensure(); return }
      visible = value
      reconcile()
    },
    dispose() {
      if (disposed) return
      disposed = true
      reconcile()
    },
    ensure,
  }
}
