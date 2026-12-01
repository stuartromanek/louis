import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { reactive, ref } from 'vue'
import { useYoutubeAudioPlayer } from '../app/components/youtube-picker/useYoutubeAudioPlayer.ts'

class TestAudio extends EventTarget {
  static latest: TestAudio
  static HAVE_FUTURE_DATA = 3
  private source = ''
  get src() { return this.source }
  set src(value: string) { this.source = value ? new URL(value, 'http://localhost').href : '' }
  preload = ''
  readyState = 0
  duration = 180
  currentTime = 0
  playCalls = 0
  constructor() { super(); TestAudio.latest = this }
  load() {}
  async play() { this.playCalls += 1; this.dispatchEvent(new Event('playing')) }
  pause() { this.dispatchEvent(new Event('pause')) }
  removeAttribute(name: string) { if (name === 'src') this.src = '' }
  completeLoad() {
    this.readyState = 4
    this.dispatchEvent(new Event('canplay'))
  }
}

function player() {
  Object.assign(globalThis, {
    ref, reactive, Audio: TestAudio, HTMLMediaElement: TestAudio,
    window: { location: { origin: 'http://localhost' } },
  })
  return useYoutubeAudioPlayer()
}

describe('picker audio preview cancellation', () => {
  it('does not start an invisible track when canplay arrives after a source switch', async (t) => {
    const preview = player()
    t.after(() => preview.destroy())
    const pending = preview.play('aaaaaaaaaaa')
    const audio = TestAudio.latest
    assert.equal(preview.isLoading.value, true)
    preview.pause()
    audio.completeLoad()
    await pending
    assert.equal(audio.playCalls, 0)
    assert.equal(preview.isPlaying.value, false)
    assert.equal(preview.isLoading.value, false)
    assert.equal(preview.error.value, null)
  })
  it('can play the next source after cancelling a pending preview', async (t) => {
    const preview = player()
    t.after(() => preview.destroy())
    const old = preview.play('aaaaaaaaaaa')
    preview.pause()
    await old
    const next = preview.play('bbbbbbbbbbb')
    TestAudio.latest.completeLoad()
    await next
    assert.equal(preview.activeId.value, 'bbbbbbbbbbb')
    assert.equal(preview.isPlaying.value, true)
    assert.equal(preview.isLoading.value, false)
    assert.equal(TestAudio.latest.playCalls, 1)
  })
})
