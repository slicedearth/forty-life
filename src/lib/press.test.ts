import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPress } from './press'

function target() {
  return {
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
    hasPointerCapture: vi.fn(() => true),
    getBoundingClientRect: () => ({ left: 0, right: 100, top: 0, bottom: 100 }),
  }
}

function pointer(pointerId = 1, currentTarget = target(), overrides = {}) {
  return { pointerId, currentTarget, button: 0, pointerType: 'touch', clientX: 50, clientY: 50, ...overrides }
}

describe('owned presses', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('cancels a pinch even when the browser sends pointerup rather than pointercancel', () => {
    const viewport = { scale: 1 }
    vi.stubGlobal('visualViewport', viewport)
    const onStep = vi.fn()
    const press = createPress({ onStep })
    const event = pointer()
    press.start(event, 1)
    viewport.scale = 2
    press.end(event)
    press.start(event, 1)
    viewport.scale = 1.7
    vi.advanceTimersByTime(600)
    expect(onStep).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    press.start(event, 1)
    press.end(event)
    expect(onStep).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('does not turn a spread inside two controls into taps when zoom is unavailable', () => {
    const step = vi.fn()
    const first = createPress({ onStep: step })
    const second = createPress({ onStep: step })
    const a = pointer(1)
    const b = pointer(2)
    first.start(a, 1)
    second.start(b, 1)
    first.move({ ...a, clientY: 20 })
    first.end(a)
    second.end({ ...b, clientY: 80 })
    vi.advanceTimersByTime(600)
    expect(step).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('allows normal touch drift but stops a hold on a drag inside the button', () => {
    const step = vi.fn()
    const press = createPress({ onStep: step })
    const event = pointer()
    press.start(event, 1)
    press.move({ ...event, clientX: 54 })
    press.end({ ...event, clientX: 56 })
    press.start(event, -1)
    vi.advanceTimersByTime(450)
    press.move({ ...event, clientX: 75 })
    vi.advanceTimersByTime(600)
    press.end(event)
    expect(step.mock.calls).toEqual([[1], [-5]])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects a second pointer and ignores its release without replacing the owner', () => {
    const step = vi.fn()
    const press = createPress({ onStep: step })
    const owner = pointer(1)
    expect(press.start(owner, -1)).toBe(true)
    expect(press.start(pointer(2), 1)).toBe(false)
    press.end(pointer(2))
    vi.advanceTimersByTime(450)
    expect(step.mock.calls).toEqual([[-5]])
    press.end(owner)
    vi.advanceTimersByTime(1000)
    expect(step.mock.calls).toEqual([[-5]])
    expect(owner.currentTarget.releasePointerCapture).toHaveBeenCalledWith(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('taps once and ignores the subsequent native pointer click', () => {
    const step = vi.fn()
    const press = createPress({ onStep: step })
    const event = pointer()
    press.start(event, 1)
    press.end(event)
    press.click({ detail: 1, pointerType: 'touch' }, 1)
    press.click({ detail: 0, pointerType: 'touch' }, 1)
    expect(step.mock.calls).toEqual([[1]])
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([-1, 1] as const)('keeps a single owner of the same control (direction %i)', direction => {
    const history: number[] = []
    const press = createPress({ onStep: amount => history.push(amount) })
    const control = target()
    const first = pointer(11, control)
    const second = pointer(12, control)
    press.start(first, direction)
    vi.advanceTimersByTime(100)
    expect(press.start(second, direction)).toBe(false)
    vi.advanceTimersByTime(510)
    press.end(first)
    press.end(second)
    vi.advanceTimersByTime(2000)
    expect(history).toEqual([5 * direction, 5 * direction])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('supports semantic keyboard/assistive clicks without a pointer', () => {
    const step = vi.fn()
    const press = createPress({ onStep: step })
    press.click({ detail: 0 }, -1)
    press.click({ detail: 0, pointerType: '' }, 1)
    expect(step.mock.calls).toEqual([[-1], [1]])
  })

  it('repeats at the hold cadence without adding a release tap', () => {
    const step = vi.fn()
    const press = createPress({ onStep: step })
    const event = pointer()
    press.start(event, 1)
    vi.advanceTimersByTime(449)
    expect(step).not.toHaveBeenCalled()
    vi.advanceTimersByTime(301)
    expect(step.mock.calls).toEqual([[5], [5], [5]])
    press.end(event)
    vi.advanceTimersByTime(1000)
    expect(step).toHaveBeenCalledTimes(3)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['cancel', 'reset', 'destroy'] as const)('cleans timers on %s and rejects late release', (method) => {
    const step = vi.fn()
    const press = createPress({ onStep: step })
    const event = pointer()
    press.start(event, 1)
    vi.advanceTimersByTime(450)
    press[method](event)
    press.end(event)
    vi.advanceTimersByTime(2000)
    expect(step.mock.calls).toEqual([[5]])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ignores cancellation from a non-owning pointer', () => {
    const step = vi.fn()
    const press = createPress({ onStep: step })
    const event = pointer()
    press.start(event, 1)
    press.cancel(pointer(2))
    press.end(event)
    expect(step.mock.calls).toEqual([[1]])
  })

  it('cancels moving/releasing outside and never turns a cancelled click into a tap', () => {
    const step = vi.fn()
    const press = createPress({ onStep: step })
    const event = pointer()
    press.start(event, 1)
    press.move({ ...event, clientX: 150 })
    press.end(event)
    press.click({ detail: 1 }, 1)
    press.start(event, 1)
    press.end({ ...event, clientY: -1 })
    vi.advanceTimersByTime(1000)
    expect(step).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps independent players and commander pips independent', () => {
    const a = vi.fn()
    const b = vi.fn()
    const first = createPress({ onStep: a })
    const second = createPress({ onStep: b })
    first.start(pointer(1), -1)
    second.start(pointer(2), 1)
    vi.advanceTimersByTime(600)
    first.reset()
    vi.advanceTimersByTime(150)
    second.end(pointer(2))
    expect(a.mock.calls).toEqual([[-5], [-5]])
    expect(b.mock.calls).toEqual([[5], [5], [5]])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects secondary mouse buttons and capture failures', () => {
    const step = vi.fn()
    const press = createPress({ onStep: step })
    expect(press.start(pointer(1, target(), { pointerType: 'mouse', button: 2 }), 1)).toBe(false)
    const failed = target()
    failed.setPointerCapture.mockImplementation(() => { throw new Error('inactive pointer') })
    expect(press.start(pointer(1, failed), 1)).toBe(false)
    vi.advanceTimersByTime(1000)
    expect(step).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops when disabled, including between repeat ticks', () => {
    const step = vi.fn()
    let enabled = true
    const press = createPress({ onStep: step, isEnabled: () => enabled })
    const event = pointer()
    press.start(event, 1)
    vi.advanceTimersByTime(450)
    enabled = false
    vi.advanceTimersByTime(150)
    press.end(event)
    press.click({ detail: 0 }, 1)
    expect(press.start(event, 1)).toBe(false)
    expect(step.mock.calls).toEqual([[5]])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not reschedule after onStep synchronously resets or destroys the press', () => {
    const step = vi.fn(() => press.destroy())
    const press = createPress({ onStep: step })
    press.start(pointer(), 1)
    vi.advanceTimersByTime(2000)
    expect(step.mock.calls).toEqual([[5]])
    expect(vi.getTimerCount()).toBe(0)
    expect(press.start(pointer(), 1)).toBe(false)
    press.click({ detail: 0 }, 1)
    expect(step).toHaveBeenCalledTimes(1)
  })
})
