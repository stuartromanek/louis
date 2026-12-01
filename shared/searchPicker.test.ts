import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { describe, it } from 'node:test'
import { computed, effectScope, onScopeDispose, ref, watch } from 'vue'

// Exercise the real composable with controlled requests. The Node test runner
// does not apply Nuxt's aliases or auto-imports.
const root = new URL('../', import.meta.url)
registerHooks({
  resolve(specifier, context, nextResolve) {
    const path = specifier.startsWith('#shared/') ? `shared/${specifier.slice(8)}`
      : specifier.startsWith('~/') ? `app/${specifier.slice(2)}` : null
    return nextResolve(path ? new URL(`${path}${path.endsWith('.ts') ? '' : '.ts'}`, root).href : specifier, context)
  },
})
Object.assign(globalThis, { ref, computed, watch, onScopeDispose })
const { useYoutubePicker } = await import('../app/components/youtube-picker/useYoutubePicker.ts')

type Request = {
  url: string
  query: Record<string, unknown>
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

function harness() {
  const provider = ref<'youtube' | 'youtube-music'>('youtube')
  const selected = ref<string[]>([])
  const states = new Map()
  const requests: Request[] = []
  Object.assign(globalThis, {
    useUserPreferences: () => ({ searchProvider: provider }),
    useUiSound: () => ({ playEvent() {} }),
    useState: (key: string, init: () => unknown) => {
      if (!states.has(key)) states.set(key, ref(init()))
      return states.get(key)
    },
    useYoutubeResultSelection: () => ({
      selectedCount: computed(() => selected.value.length),
      selectedKeySet: computed(() => new Set(selected.value)),
      setSelectedKeys: (keys: string[]) => { selected.value = keys },
      addSelectedKeys: (keys: string[]) => { selected.value.push(...keys) },
      clear: () => { selected.value = [] },
    }),
    $fetch: (url: string, options: { query: Record<string, unknown> }) => new Promise((resolve, reject) => {
      requests.push({ url, query: options.query, resolve, reject })
    }),
  })
  const scope = effectScope()
  const picker = scope.run(() => useYoutubePicker())!
  return { provider, picker, requests, selected, scope }
}

const song = (id: string) => ({
  id, title: `Song ${id}`, channelTitle: 'Artist', thumbnailUrl: '', publishedAt: '', durationSeconds: 180,
})
async function flush() { for (let i = 0; i < 8; i++) await Promise.resolve() }

describe('search source switching', () => {
  it('reruns the same query for the new source and ignores a late earlier response', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const h = harness()
    t.after(() => h.scope.stop())
    h.picker.query.value = 'Here comes the sun'
    const oldSearch = h.picker.search()
    h.selected.value = ['old-selection']
    h.provider.value = 'youtube-music'
    assert.equal(h.requests.length, 2)
    assert.equal(h.requests[1]!.url, '/api/search')
    assert.equal(h.requests[1]!.query.source, 'youtube-music')
    assert.equal(h.requests[1]!.query.q, 'Here comes the sun')
    assert.deepEqual(h.selected.value, [])
    h.requests[1]!.resolve({ items: [song('bbbbbbbbbbb')] })
    await flush()
    t.mock.timers.tick(2500)
    await flush()
    h.requests[0]!.resolve({ items: [song('aaaaaaaaaaa')], nextPageToken: 'old-token' })
    await oldSearch
    assert.deepEqual(h.picker.results.value.map(item => item.id), ['bbbbbbbbbbb'])
    assert.equal(h.picker.nextPageToken.value, undefined)
    assert.equal(h.picker.status.value, 'idle')
  })

  it('does not append old pagination or clear the new source loading state', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const h = harness()
    t.after(() => h.scope.stop())
    h.picker.query.value = 'Song'
    const initial = h.picker.search()
    h.requests[0]!.resolve({ items: [song('aaaaaaaaaaa')], nextPageToken: 'ytdlp:13' })
    await flush()
    t.mock.timers.tick(2500)
    await initial
    const more = h.picker.loadMore()
    h.provider.value = 'youtube-music'
    h.requests[1]!.reject(new Error('Late pagination error'))
    await more
    assert.equal(h.picker.errorMessage.value, '')
    assert.equal(h.picker.status.value, 'loading')
    h.requests[2]!.resolve({ items: [song('bbbbbbbbbbb')], nextPageToken: 'ytmusic:13' })
    await flush()
    t.mock.timers.tick(2500)
    await flush()
    const newMore = h.picker.loadMore()
    assert.equal(h.requests[3]!.query.source, 'youtube-music')
    assert.equal(h.requests[3]!.query.pageToken, 'ytmusic:13')
    h.requests[3]!.resolve({ items: [song('bbbbbbbbbbb'), song('ccccccccccc')] })
    await newMore
    assert.deepEqual(h.picker.results.value.map(item => item.id), ['bbbbbbbbbbb', 'ccccccccccc'])
  })

  it('opens pasted music links directly and leaves them intact when changing the search source', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const h = harness()
    t.after(() => h.scope.stop())
    h.picker.query.value = 'https://music.youtube.com/watch?v=aaaaaaaaaaa'
    const opening = h.picker.search()
    assert.equal(h.requests[0]!.url, '/api/youtube/videos')
    h.provider.value = 'youtube-music'
    assert.equal(h.requests.length, 1)
    h.requests[0]!.resolve({ items: [song('aaaaaaaaaaa')] })
    await flush()
    t.mock.timers.tick(2500)
    await opening
    assert.equal(h.picker.searchSource.value, 'video')
    assert.equal(h.picker.results.value[0]?.id, 'aaaaaaaaaaa')
  })
})
