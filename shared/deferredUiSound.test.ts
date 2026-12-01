import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createDeferredUiSound } from '../app/utils/deferredUiSound.ts'

function harness(t: import('node:test').TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let nextFrame = 0
  const frames = new Map<number, FrameRequestCallback>()
  t.mock.method(globalThis, 'requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback)
    return nextFrame
  })
  t.mock.method(globalThis, 'cancelAnimationFrame', (id: number) => { frames.delete(id) })
  const played: string[] = []
  const sound = createDeferredUiSound(event => { played.push(event) })
  function paint() {
    const callbacks = [...frames.values()]
    frames.clear()
    for (const callback of callbacks) callback(0)
  }
  return { sound, played, paint, frames }
}

// Node has no animation frames; mock their boundary separately from timer tasks.
Object.assign(globalThis, {
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
})

describe('deferred typing sounds', () => {
  it('does no playback in the keystroke handler or the pre-paint callback', (t) => {
    const h = harness(t)
    h.sound.schedule('type')
    assert.deepEqual(h.played, [])
    t.mock.timers.tick(0)
    assert.deepEqual(h.played, [])
    h.paint()
    assert.deepEqual(h.played, [])
    t.mock.timers.tick(0)
    assert.deepEqual(h.played, ['type'])
    h.sound.schedule('disabled')
    h.paint()
    t.mock.timers.tick(0)
    assert.deepEqual(h.played, ['type', 'disabled'])
  })

  it('coalesces rapid keys and waits for a fresh frame when input follows the frame callback', (t) => {
    const h = harness(t)
    for (let i = 0; i < 100; i++) h.sound.schedule('type')
    assert.equal(h.frames.size, 1)
    h.paint()
    h.sound.schedule('disabled')
    assert.equal(h.frames.size, 1)
    t.mock.timers.tick(0)
    assert.deepEqual(h.played, [])
    h.paint()
    assert.deepEqual(h.played, [])
    t.mock.timers.tick(0)
    assert.deepEqual(h.played, ['disabled'])
  })

  it('cancels pending animation frames on teardown', (t) => {
    const h = harness(t)
    h.sound.schedule('type')
    h.sound.cancel()
    assert.equal(h.frames.size, 0)
    h.paint()
    t.mock.timers.tick(0)
    assert.deepEqual(h.played, [])
  })

  it('cancels pending playback tasks and can schedule again', (t) => {
    const h = harness(t)
    h.sound.schedule('type')
    h.paint()
    h.sound.cancel()
    t.mock.timers.tick(0)
    assert.deepEqual(h.played, [])
    h.sound.schedule('type')
    h.paint()
    t.mock.timers.tick(0)
    assert.deepEqual(h.played, ['type'])
  })
})
