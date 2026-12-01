import type { UiSoundEvent } from './uiSoundRegistry'

/** Yield to input rendering before doing media work for high-frequency sounds. */
export function createDeferredUiSound(playEvent: (event: UiSoundEvent) => void) {
  let pending: UiSoundEvent | null = null
  let frame: number | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  function schedule(event: UiSoundEvent) {
    // Keep only the latest sound while waiting, so fast typing cannot build a queue.
    pending = event
    if (frame !== null) return
    // A new key after the frame callback needs its own rendering opportunity.
    // The earlier timer is only safe for input that preceded that frame.
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }

    frame = requestAnimationFrame(() => {
      frame = null
      // Animation callbacks run before paint. Yield another task so playback does
      // not block that frame's text update.
      timer = setTimeout(() => {
        timer = null
        const event = pending
        pending = null
        if (event !== null) playEvent(event)
      }, 0)
    })
  }

  function cancel() {
    if (frame !== null) cancelAnimationFrame(frame)
    if (timer !== null) clearTimeout(timer)
    frame = null
    timer = null
    pending = null
  }

  return { schedule, cancel }
}
