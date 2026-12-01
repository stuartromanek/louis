import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createError } from 'h3'
import { enrichYoutubeMusicPage, youtubeMusicNextPage, youtubeMusicSearchRequest } from './youtube-music-results.ts'

const first = { id: 'aaaaaaaaaaa', title: 'Album track' }
const second = { id: 'bbbbbbbbbbb', title: 'Another song' }
const detail = {
  ...first, channelTitle: 'Artist - Topic', thumbnailUrl: 'https://example.com/art.jpg',
  publishedAt: '', durationSeconds: 186, artist: 'Artist', album: 'Album',
}

describe('YT Music search', () => {
  it('uses the Songs section and keeps special characters inside the encoded query', () => {
    const request = youtubeMusicSearchRequest('A & B #live', undefined, 12)
    assert.equal(request.start, 1)
    assert.equal(request.args.at(-1), 'https://music.youtube.com/search?q=A%20%26%20B%20%23live#songs')
    assert.deepEqual(request.args.slice(0, 5), ['--flat-playlist', '--playlist-start', '1', '--playlist-end', '12'])
    assert.equal(youtubeMusicSearchRequest('A & B #live', 'ytmusic:13', 12).args[4], '24')
    assert.notEqual(request.cacheKey, youtubeMusicSearchRequest('A & B #live', 'ytmusic:13', 12).cacheKey)
  })
  it('rejects tokens from other sources and malformed offsets', () => {
    for (const token of ['CAUQAA', 'ytdlp:13', 'ytmusic:', 'ytmusic:-1', 'ytmusic:1.5', 'ytmusic:Infinity']) {
      assert.throws(() => youtubeMusicSearchRequest('test', token, 12), { statusCode: 400 })
    }
  })
  it('advances pagination by raw entries, including unavailable or duplicate rows', () => {
    assert.equal(youtubeMusicNextPage(13, 12, 12), 'ytmusic:25')
    assert.equal(youtubeMusicNextPage(13, 3, 12), undefined)
  })
  it('enriches flat stubs before filtering, preserving order and removing unavailable results', async () => {
    const result = await enrichYoutubeMusicPage([first, second, first], async ids => {
      assert.deepEqual(ids, [first.id, second.id])
      return { items: [detail] }
    })
    assert.equal(result.length, 1)
    assert.equal(result[0]?.durationSeconds, 186)
    assert.equal(result[0]?.artist, 'Artist')
    assert.equal(result[0]?.album, 'Album')
  })
  it('avoids metadata requests when search already supplied usable details', async () => {
    const result = await enrichYoutubeMusicPage([
      { ...first, channel: 'Artist', duration: 186, artist: 'Artist', album: 'Album' },
    ], async () => { throw new Error('Unexpected metadata lookup') })
    assert.equal(result[0]?.album, 'Album')
  })
  it('recovers the available tracks when one track breaks a batch metadata request', async () => {
    const result = await enrichYoutubeMusicPage([first, second], async ids => {
      if (ids.length > 1 || ids[0] === second.id) throw createError({ statusCode: 404, message: 'Unavailable' })
      return { items: [detail] }
    })
    assert.deepEqual(result.map(item => item.id), [first.id])
  })
  it('keeps usable search results when a single missing track fails enrichment', async () => {
    const result = await enrichYoutubeMusicPage([
      { ...first, channel: 'Artist', duration: 186 }, second,
    ], async () => { throw createError({ statusCode: 404, message: 'Unavailable' }) })
    assert.deepEqual(result.map(item => item.id), [first.id])
  })
  it('reports upstream failures instead of silently returning an empty search', async () => {
    await assert.rejects(enrichYoutubeMusicPage([first, second], async () => {
      throw new Error('Sign in to confirm you are not a bot')
    }), /Sign in/)
  })
  it('does not fan out a batch failure caused by a bot wall, timeout, or network outage', async () => {
    const entries = Array.from({ length: 12 }, (_, index) => ({
      id: `id${String(index).padStart(9, '0')}`, title: `Song ${index}`,
    }))
    for (const statusCode of [502, 503, 504]) {
      let calls = 0
      const error = createError({ statusCode, message: 'Upstream failed' })
      await assert.rejects(enrichYoutubeMusicPage(entries, async () => {
        calls += 1
        throw error
      }), actual => actual === error)
      assert.equal(calls, 1)
    }
  })
})
