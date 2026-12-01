import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { appendSearchResults, isSearchProvider, normalizeSearchProvider } from './searchProviders.ts'

describe('search providers', () => {
  it('preserves supported preferences and defaults missing or retired sources to YouTube', () => {
    assert.equal(normalizeSearchProvider('youtube-music'), 'youtube-music')
    for (const value of [undefined, null, 'spotify', ['youtube'], {}]) {
      assert.equal(isSearchProvider(value), false)
      assert.equal(normalizeSearchProvider(value), 'youtube')
    }
  })
  it('preserves existing results while deduplicating overlapping search pages by video id', () => {
    assert.deepEqual(appendSearchResults([{ id: 'a', title: 'Original' }], [
      { id: 'a', title: 'New title' }, { id: 'b', title: 'Second' }, { id: 'b', title: 'Repeated' },
    ]), [{ id: 'a', title: 'Original' }, { id: 'b', title: 'Second' }])
  })
})
