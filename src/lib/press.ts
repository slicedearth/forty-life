interface CaptureTarget {
  setPointerCapture: (pointerId: number) => void
  releasePointerCapture: (pointerId: number) => void
  hasPointerCapture: (pointerId: number) => boolean
  getBoundingClientRect: () => { left: number; right: number; top: number; bottom: number }
}

interface PointerInput {
  pointerId: number
  pointerType: string
  currentTarget: EventTarget | CaptureTarget | null
  button: number
  clientX: number
  clientY: number
}

interface PressOptions {
  onStep: (delta: number) => void
  isEnabled?: () => boolean
}

// A touch can move well inside a large life button without triggering pointercancel.
const TOUCH_DRIFT_PX = 16

/** A controller owns one pointer; share it between a player's +/- life buttons. */
export function createPress({ onStep, isEnabled = () => true }: PressOptions) {
  let active: {
    pointerId: number
    target: CaptureTarget
    direction: 1 | -1
    held: boolean
    scale: number
    startX: number
    startY: number
  } | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined
  let interval: ReturnType<typeof setInterval> | undefined
  let destroyed = false
  const scale = () => globalThis.visualViewport?.scale ?? 1
  const valid = (owner: NonNullable<typeof active>) =>
    active === owner && owner.scale === scale() && !destroyed && isEnabled()

  function reset() {
    const previous = active
    active = undefined
    clearTimeout(timeout)
    clearInterval(interval)
    timeout = undefined
    interval = undefined
    if (previous) {
      try {
        if (previous.target.hasPointerCapture(previous.pointerId)) {
          previous.target.releasePointerCapture(previous.pointerId)
        }
      } catch {
        // The browser may have already released capture or removed the target.
      }
    }
  }

  function withinPress(event: PointerInput, owner: NonNullable<typeof active>) {
    if (event.pointerType === 'touch' &&
      Math.hypot(event.clientX - owner.startX, event.clientY - owner.startY) > TOUCH_DRIFT_PX) return false
    const rect = owner.target.getBoundingClientRect()
    return event.clientX >= rect.left && event.clientX <= rect.right
      && event.clientY >= rect.top && event.clientY <= rect.bottom
  }

  function start(event: PointerInput, direction: 1 | -1) {
    if (destroyed || !isEnabled() || active || event.button !== 0 || !event.currentTarget) return false
    const target = event.currentTarget as CaptureTarget
    try {
      target.setPointerCapture(event.pointerId)
    } catch {
      return false
    }
    const owner = {
      pointerId: event.pointerId, target, direction, held: false, scale: scale(),
      startX: event.clientX, startY: event.clientY,
    }
    active = owner
    timeout = setTimeout(() => {
      timeout = undefined
      if (!valid(owner)) {
        reset()
        return
      }
      owner.held = true
      onStep(direction * 5)
      // onStep can synchronously change the session or destroy this controller.
      if (!valid(owner)) {
        reset()
        return
      }
      interval = setInterval(() => {
        if (!valid(owner)) reset()
        else onStep(direction * 5)
      }, 150)
    }, 450)
    return true
  }

  function end(event: PointerInput) {
    if (!active || active.pointerId !== event.pointerId) return
    const owner = active
    const tap = !owner.held && withinPress(event, owner) && valid(owner)
    reset()
    if (tap) onStep(owner.direction)
  }

  function cancel(event: Pick<PointerInput, 'pointerId'>) {
    if (active?.pointerId !== event.pointerId) return false
    reset()
    return true
  }

  function move(event: PointerInput) {
    if (active?.pointerId !== event.pointerId || (valid(active) && withinPress(event, active))) return false
    return cancel(event)
  }

  function click(event: { detail: number; pointerType?: string }, direction: 1 | -1) {
    // Native keyboard/AT activation has no pointer type and zero click detail.
    // Pointer clicks are handled on release, even when cancelled/rejected.
    if (!destroyed && isEnabled() && !active && event.detail === 0 && !event.pointerType) {
      onStep(direction)
    }
  }

  function destroy() {
    destroyed = true
    reset()
  }

  return { start, end, cancel, move, click, reset, destroy }
}
