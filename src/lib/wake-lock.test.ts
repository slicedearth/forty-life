import { describe, expect, it, vi } from 'vitest'
import { createWakeLockManager, type WakeLockHandle, type WakeLockRequest } from './wake-lock'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function sentinel() {
  const listeners = new Set<() => void>()
  const handle: WakeLockHandle = {
    released: false,
    release: vi.fn(async () => {}),
    addEventListener: vi.fn((_type, listener) => { listeners.add(listener) }),
    removeEventListener: vi.fn((_type, listener) => { listeners.delete(listener) }),
  }
  return {
    handle,
    emitRelease() {
      Object.assign(handle, { released: true })
      for (const listener of listeners) listener()
    },
    listeners,
  }
}

function activate(manager: ReturnType<typeof createWakeLockManager>) {
  manager.setVisible(true)
  manager.setActive(true)
  return manager.ensure()
}

describe('generation-owned wake lock', () => {
  it('starts inactive and hidden and requires both conditions', async () => {
    const lock = sentinel()
    const request = vi.fn(async () => lock.handle)
    const manager = createWakeLockManager(request)
    await manager.ensure()
    manager.setActive(true)
    await manager.ensure()
    expect(request).not.toHaveBeenCalled()
    manager.setVisible(true)
    await manager.ensure()
    expect(request).toHaveBeenCalledTimes(1)
    manager.dispose()
  })

  it('deduplicates pending and acquired requests, including repeated setters', async () => {
    const grant = deferred<WakeLockHandle>()
    const lock = sentinel()
    const request = vi.fn(() => grant.promise)
    const manager = createWakeLockManager(request)
    const pending = activate(manager)
    manager.setActive(true)
    manager.setVisible(true)
    expect(manager.ensure()).toBe(pending)
    await Promise.resolve()
    expect(request).toHaveBeenCalledTimes(1)
    grant.resolve(lock.handle)
    await pending
    await manager.ensure()
    expect(request).toHaveBeenCalledTimes(1)
    expect(lock.listeners.size).toBe(1)
    manager.dispose()
  })

  it.each(['inactive', 'hidden', 'disposed'] as const)(
    'releases an acquired lock when %s',
    async condition => {
      const lock = sentinel()
      const manager = createWakeLockManager(async () => lock.handle)
      await activate(manager)
      if (condition === 'inactive') manager.setActive(false)
      if (condition === 'hidden') manager.setVisible(false)
      if (condition === 'disposed') manager.dispose()
      expect(lock.handle.release).toHaveBeenCalledTimes(1)
      expect(lock.listeners.size).toBe(0)
      await manager.ensure()
      manager.dispose()
      expect(lock.handle.release).toHaveBeenCalledTimes(1)
    }
  )

  it.each(['inactive', 'hidden', 'disposed'] as const)(
    'releases a late grant when %s',
    async condition => {
      const grant = deferred<WakeLockHandle>()
      const lock = sentinel()
      const manager = createWakeLockManager(() => grant.promise)
      const pending = activate(manager)
      await Promise.resolve()
      if (condition === 'inactive') manager.setActive(false)
      if (condition === 'hidden') manager.setVisible(false)
      if (condition === 'disposed') manager.dispose()
      grant.resolve(lock.handle)
      await pending
      expect(lock.handle.release).toHaveBeenCalledTimes(1)
      expect(lock.listeners.size).toBe(0)
      manager.dispose()
    }
  )

  it.each(['active', 'visible'] as const)(
    'does not let an old %s generation replace a newer grant',
    async condition => {
      const oldGrant = deferred<WakeLockHandle>()
      const newGrant = deferred<WakeLockHandle>()
      const oldLock = sentinel()
      const newLock = sentinel()
      const request = vi.fn().mockReturnValueOnce(oldGrant.promise).mockReturnValueOnce(newGrant.promise)
      const manager = createWakeLockManager(request)
      const oldPending = activate(manager)
      await Promise.resolve()
      if (condition === 'active') {
        manager.setActive(false)
        manager.setActive(true)
      } else {
        manager.setVisible(false)
        manager.setVisible(true)
      }
      const newPending = manager.ensure()
      newGrant.resolve(newLock.handle)
      await newPending
      oldGrant.resolve(oldLock.handle)
      await oldPending
      expect(oldLock.handle.release).toHaveBeenCalledTimes(1)
      expect(newLock.handle.release).not.toHaveBeenCalled()
      await manager.ensure()
      expect(request).toHaveBeenCalledTimes(2)
      manager.dispose()
      expect(newLock.handle.release).toHaveBeenCalledTimes(1)
    }
  )

  it('keeps a newer pending request when an old request rejects', async () => {
    const oldGrant = deferred<WakeLockHandle>()
    const newGrant = deferred<WakeLockHandle>()
    const lock = sentinel()
    const request = vi.fn().mockReturnValueOnce(oldGrant.promise).mockReturnValueOnce(newGrant.promise)
    const manager = createWakeLockManager(request)
    const oldPending = activate(manager)
    await Promise.resolve()
    manager.setVisible(false)
    manager.setVisible(true)
    const newPending = manager.ensure()
    oldGrant.reject(new Error('old request denied'))
    await oldPending
    expect(manager.ensure()).toBe(newPending)
    newGrant.resolve(lock.handle)
    await newPending
    expect(request).toHaveBeenCalledTimes(2)
    manager.dispose()
  })

  it.each(['throw', 'reject'] as const)('contains request %s and permits an explicit retry', async failure => {
    const lock = sentinel()
    const request = vi.fn<WakeLockRequest>(() => {
      if (failure === 'throw') throw new Error('unsupported')
      return Promise.reject(new Error('denied'))
    })
    const manager = createWakeLockManager(request)
    await expect(activate(manager)).resolves.toBeUndefined()
    request.mockImplementation(async () => lock.handle)
    await manager.ensure()
    expect(request).toHaveBeenCalledTimes(2)
    manager.dispose()
  })

  it('handles browser release without an automatic retry loop', async () => {
    const first = sentinel()
    const second = sentinel()
    const request = vi.fn().mockResolvedValueOnce(first.handle).mockResolvedValueOnce(second.handle)
    const manager = createWakeLockManager(request)
    await activate(manager)
    first.emitRelease()
    expect(first.listeners.size).toBe(0)
    expect(request).toHaveBeenCalledTimes(1)
    await manager.ensure()
    expect(request).toHaveBeenCalledTimes(2)
    manager.dispose()
    expect(first.handle.release).not.toHaveBeenCalled()
    expect(second.handle.release).toHaveBeenCalledTimes(1)
  })

  it('ignores a captured stale release listener after a new grant', async () => {
    const first = sentinel()
    const second = sentinel()
    const request = vi.fn().mockResolvedValueOnce(first.handle).mockResolvedValueOnce(second.handle)
    const manager = createWakeLockManager(request)
    await activate(manager)
    const staleListener = [...first.listeners][0]
    manager.setVisible(false)
    manager.setVisible(true)
    await manager.ensure()
    staleListener()
    await manager.ensure()
    expect(request).toHaveBeenCalledTimes(2)
    manager.dispose()
    expect(second.handle.release).toHaveBeenCalledTimes(1)
  })

  it('does not retain a grant already released by the browser', async () => {
    const lock = sentinel()
    lock.emitRelease()
    const request = vi.fn(async () => lock.handle)
    const manager = createWakeLockManager(request)
    await activate(manager)
    expect(lock.listeners.size).toBe(0)
    expect(lock.handle.release).not.toHaveBeenCalled()
    expect(request).toHaveBeenCalledTimes(1)
    manager.dispose()
  })

  it('does not let a delayed old release completion clear a new lock', async () => {
    const releasing = deferred<void>()
    const first = sentinel()
    const second = sentinel()
    vi.mocked(first.handle.release).mockReturnValue(releasing.promise)
    const request = vi.fn().mockResolvedValueOnce(first.handle).mockResolvedValueOnce(second.handle)
    const manager = createWakeLockManager(request)
    await activate(manager)
    manager.setActive(false)
    manager.setActive(true)
    await manager.ensure()
    releasing.resolve()
    await releasing.promise
    await manager.ensure()
    expect(request).toHaveBeenCalledTimes(2)
    manager.dispose()
    expect(second.handle.release).toHaveBeenCalledTimes(1)
  })

  it('retries a released sentinel even if its release event was not observed', async () => {
    const first = sentinel()
    const second = sentinel()
    const request = vi.fn().mockResolvedValueOnce(first.handle).mockResolvedValueOnce(second.handle)
    const manager = createWakeLockManager(request)
    await activate(manager)
    Object.assign(first.handle, { released: true })
    await manager.ensure()
    expect(request).toHaveBeenCalledTimes(2)
    expect(first.listeners.size).toBe(0)
    expect(first.handle.release).not.toHaveBeenCalled()
    manager.dispose()
  })

  it.each(['throw', 'reject'] as const)('contains release %s without losing the next generation', async failure => {
    const first = sentinel()
    const second = sentinel()
    vi.mocked(first.handle.release).mockImplementation(() => {
      if (failure === 'throw') throw new Error('release failed')
      return Promise.reject(new Error('release failed'))
    })
    const request = vi.fn().mockResolvedValueOnce(first.handle).mockResolvedValueOnce(second.handle)
    const manager = createWakeLockManager(request)
    await activate(manager)
    expect(() => manager.setActive(false)).not.toThrow()
    manager.setActive(true)
    await manager.ensure()
    manager.dispose()
    await Promise.resolve()
    expect(second.handle.release).toHaveBeenCalledTimes(1)
  })

  it('never requests again after idempotent disposal', async () => {
    const request = vi.fn(async () => sentinel().handle)
    const manager = createWakeLockManager(request)
    manager.dispose()
    manager.dispose()
    manager.setActive(true)
    manager.setVisible(true)
    await manager.ensure()
    expect(request).not.toHaveBeenCalled()
  })
})
