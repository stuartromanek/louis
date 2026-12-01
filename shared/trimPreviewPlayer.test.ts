import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { describe, it } from 'node:test'
import { effectScope, nextTick, onScopeDispose, ref, watch } from 'vue'

const root = new URL('../', import.meta.url)
registerHooks({
  resolve(specifier, context, nextResolve) {
    const path = specifier.startsWith('~/') ? `app/${specifier.slice(2)}` : null
    return nextResolve(path ? new URL(`${path}.ts`, root).href : specifier, context)
  },
})
Object.assign(globalThis, { ref, watch, onUnmounted: onScopeDispose })
const { useTrimPreviewPlayer } = await import('../app/components/track-trim/useTrimPreviewPlayer.ts')

class TestAudio extends EventTarget {
  static latest: TestAudio
  static stallLoad = false
  preload = ''
  private source = ''
  get src() { return this.source }
  set src(value: string) { this.source = value ? new URL(value, 'http://localhost').href : '' }
  paused = true
  readyState = 0
  duration = 200
  currentTime = 0
  constructor() { super(); TestAudio.latest = this }
  load() {
    if (!this.src || TestAudio.stallLoad) return
    queueMicrotask(() => {
      this.readyState = 4
      this.dispatchEvent(new Event('loadedmetadata'))
      this.dispatchEvent(new Event('canplay'))
    })
  }
  async play() { this.paused = false; this.dispatchEvent(new Event('playing')) }
  pause() { this.paused = true; this.dispatchEvent(new Event('pause')) }
  removeAttribute(name: string) { if (name === 'src') this.src = '' }
}

function harness() {
  TestAudio.stallLoad = false
  Object.assign(globalThis, { Audio: TestAudio, window: { location: { origin: 'http://localhost' } } })
  const options = { youtubeId: ref<string | null>('aaaaaaaaaaa'), offsetSeconds: ref(0), trimStart: ref(0), trimEnd: ref(200) }
  const scope = effectScope()
  const player = scope.run(() => useTrimPreviewPlayer(options))!
  return { player, options, cleanup() { scope.stop() } }
}
async function flush() { for (let i = 0; i < 8; i++) await Promise.resolve() }

describe('trim preview player', () => {
  it('does not disable Play when seeking emits waiting while paused', async (t) => {
    const h = harness(); t.after(h.cleanup)
    await h.player.play()
    h.player.pause()
    TestAudio.latest.dispatchEvent(new Event('waiting'))
    assert.equal(h.player.isLoading.value, false)
    await h.player.play()
    assert.equal(h.player.isPlaying.value, true)
  })

  it('cancels pending loading when the dialog closes and allows another play', async (t) => {
    const h = harness(); t.after(h.cleanup)
    TestAudio.stallLoad = true
    const pending = h.player.play()
    assert.equal(h.player.isLoading.value, true)
    h.player.pause()
    assert.equal(h.player.isLoading.value, false)
    await pending
    TestAudio.stallLoad = false
    // The retained source may still be unready after an interrupted first load.
    TestAudio.latest.readyState = 4
    await h.player.play()
    assert.equal(h.player.isPlaying.value, true)
  })

  it('resets pending playback when changing tracks', async (t) => {
    const h = harness(); t.after(h.cleanup)
    TestAudio.stallLoad = true
    const pending = h.player.play()
    h.options.youtubeId.value = 'bbbbbbbbbbb'
    await nextTick()
    assert.equal(h.player.isLoading.value, false)
    await pending
    TestAudio.stallLoad = false
    await h.player.play()
    assert.equal(h.player.isPlaying.value, true)
  })

  it('ends a stalled seek with a retryable error instead of an infinite spinner', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const h = harness(); t.after(h.cleanup)
    h.options.trimStart.value = 20
    const pending = h.player.play()
    await flush()
    assert.equal(h.player.isLoading.value, true)
    t.mock.timers.tick(30000)
    await flush()
    assert.equal(h.player.isLoading.value, false)
    assert.equal(h.player.error.value, 'Preview unavailable')
    await pending
  })
})
