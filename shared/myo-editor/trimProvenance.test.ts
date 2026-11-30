import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildSavePlan, EMPTY_CARD_DETAIL, playlistSaveExtractsYoutube } from './buildSavePlan.ts'
import { cardToPlaylist } from './cardToPlaylist.ts'
import { buildProvenance, parseProvenance } from './parseProvenance.ts'
import { playlistToYotoContent } from './playlistToYotoContent.ts'
import { pendingTargetFrom } from './planPendingUpdates.ts'
import { applyProbedDurations, applySourceTrimAndSplit, updateSourceTrimAndSplit } from './splitTrack.ts'
import { effectiveCutRange, isTrimmed, previewWindow, trimmedDurationSeconds } from './trackTrim.ts'
import type { PlaylistTrack, TranscodedAudioResult, YotoCardDetail } from './types.ts'

function source(overrides: Partial<PlaylistTrack> = {}): PlaylistTrack {
  return {
    id: 'abcdefghijk',
    title: 'Source video',
    subtitle: '',
    thumbnailUrl: '',
    source: 'app-youtube',
    youtubeId: 'abcdefghijk',
    duration: 120,
    ...overrides,
  }
}

/** Exercise the actual save serializer, manifest parser and editor mapper together. */
function saveAndReopen(playlist: PlaylistTrack[], baseline: PlaylistTrack[] = [], detail = EMPTY_CARD_DETAIL) {
  const plan = buildSavePlan(baseline, playlist, detail)
  assert.deepEqual(plan.errors, [])
  const uploaded = new Map<number, TranscodedAudioResult>()
  plan.tracks.forEach((action, index) => {
    if (action.kind !== 'extract-youtube') return
    uploaded.set(index, {
      transcodedSha256: `hash-${index}`,
      transcodedInfo: {
        duration: effectiveCutRange(playlist[index]!)?.durationSeconds ?? playlist[index]!.duration,
        fileSize: 1000,
        channels: 2,
        format: 'aac',
      },
    })
  })
  const built = playlistToYotoContent('Playlist', playlist, plan.tracks, uploaded)
  const saved: YotoCardDetail = {
    cardId: 'card-1',
    title: 'Playlist',
    contentVersion: built.contentVersion,
    metadataNote: built.note,
    feedUrl: null,
    metadata: { title: 'Playlist', note: built.note },
    chapters: built.chapters.map(chapter => ({
      ...chapter,
      tracks: chapter.tracks.map(track => ({ ...track, chapterKey: chapter.key, trackKey: track.key })),
    })),
  }
  return { built, detail: saved, tracks: cardToPlaylist(saved).tracks }
}

describe('trim provenance round trip', () => {
  it('restores a standalone trim, full timeline, cut duration and YouTube origin', () => {
    const edited = applySourceTrimAndSplit(source(), { startSeconds: 15, endSeconds: 75 }, 120)
    const { tracks, built } = saveAndReopen(edited)
    const restored = tracks[0]!
    assert.equal(restored.youtubeId, 'abcdefghijk')
    assert.equal(restored.source, 'app-youtube')
    assert.deepEqual(restored.trim, { startSeconds: 15, endSeconds: 75 })
    assert.equal(restored.sourceDurationSeconds, 120)
    assert.equal(restored.duration, 60)
    assert.equal(restored.yotoReuse?.duration, 60)
    assert.equal(built.totalDuration, 60)
    assert.equal(isTrimmed(restored), true)
    assert.equal(trimmedDurationSeconds(restored), 60)
    assert.deepEqual(previewWindow(restored), { startSeconds: 0, durationSeconds: 120 })
    assert.deepEqual(effectiveCutRange(restored), { startSeconds: 15, durationSeconds: 60 })
  })

  it('keeps restored cuts reusable through another save and reopen', () => {
    const edited = applySourceTrimAndSplit(source(), { startSeconds: 15, endSeconds: 75 }, 120)
    const first = saveAndReopen(edited)
    assert.equal(playlistSaveExtractsYoutube(first.tracks, first.tracks, first.detail), false)
    assert.equal(pendingTargetFrom('card-1', {
      baseline: first.tracks, playlist: first.tracks, cardTitle: 'Playlist',
    }, null).extractsYoutube, false)
    const second = saveAndReopen(first.tracks, first.tracks, first.detail)
    assert.deepEqual(second.tracks[0]?.trim, edited[0]?.trim)
    assert.equal(second.tracks[0]?.sourceDurationSeconds, 120)
    assert.equal(second.tracks[0]?.yotoReuse?.trackUrl, first.tracks[0]?.yotoReuse?.trackUrl)
  })

  it('preserves source timing across a reorder and artwork/title changes', () => {
    const first = saveAndReopen([
      ...applySourceTrimAndSplit(source(), { startSeconds: 15, endSeconds: 75 }, 120),
      source({ id: 'lmnopqrstuv', youtubeId: 'lmnopqrstuv' }),
    ])
    const cut = first.tracks[0]!
    const edited = [first.tracks[1]!, {
      ...cut,
      title: 'Renamed track',
      yotoReuse: { ...cut.yotoReuse!, display: { icon16x16: 'yoto:#new-icon' } },
    }]
    const plan = buildSavePlan(first.tracks, edited, first.detail)
    assert.deepEqual(plan.tracks.map(action => action.kind), ['reuse-yoto', 'reuse-yoto'])
    const second = saveAndReopen(edited, first.tracks, first.detail)
    assert.deepEqual(second.tracks[1]?.trim, cut.trim)
    assert.equal(second.tracks[1]?.sourceDurationSeconds, 120)
    assert.equal(second.tracks[1]?.chapterKey, '02')
    assert.equal(second.tracks[1]?.yotoReuse?.display?.icon16x16, 'yoto:#new-icon')
  })

  it('restores the overall trim and absolute cut ranges of split parts', () => {
    const edited = applySourceTrimAndSplit(source({ duration: 7200 }), {
      startSeconds: 600, endSeconds: 6600,
    }, 7200)
    const first = saveAndReopen(edited)
    assert.equal(first.tracks.length, 2)
    first.tracks.forEach((track, index) => {
      assert.deepEqual(track.trim, { startSeconds: 600, endSeconds: 6600 })
      assert.equal(track.sourceDurationSeconds, 7200)
      assert.equal(track.split?.startSeconds, 600 + index * 3000)
      assert.equal(track.split?.durationSeconds, 3000)
      assert.equal(trimmedDurationSeconds(track), 3000)
      assert.equal(isTrimmed(track), true)
    })
    assert.equal(playlistSaveExtractsYoutube(first.tracks, first.tracks, first.detail), false)
    const second = saveAndReopen(first.tracks, first.tracks, first.detail)
    assert.deepEqual(second.tracks.map(track => track.trim), first.tracks.map(track => track.trim))
  })

  it('uses a restored source duration even when split metadata has no legacy duration field', () => {
    const part = source({
      duration: 3000,
      sourceDurationSeconds: 7200,
      split: { groupId: 'video', index: 0, count: 2, startSeconds: 0, durationSeconds: 3000 },
    })
    assert.deepEqual(effectiveCutRange(part), { startSeconds: 0, durationSeconds: 3000 })
  })

  it('does not mistake a legacy split part duration for the full source duration', () => {
    const parts = [0, 1].map(index => source({
      id: `abcdefghijk#p${index}`,
      duration: 3000,
      split: { groupId: 'video', index, count: 2, startSeconds: index * 3000, durationSeconds: 3000 },
    }))
    const { tracks } = saveAndReopen(parts)
    assert.equal(tracks[0]?.sourceDurationSeconds, undefined)
    assert.equal(tracks[1]?.sourceDurationSeconds, undefined)
  })

  it('persists the probed source duration and scaled trim instead of metadata estimates', () => {
    const edited = applySourceTrimAndSplit(source({ duration: 185 }), {
      startSeconds: 0, endSeconds: 184.94,
    }, 185)
    const probed = applyProbedDurations(edited, new Map([['abcdefghijk', 184.8]]))
    const { tracks } = saveAndReopen(probed)
    assert.equal(tracks[0]?.sourceDurationSeconds, 184.8)
    assert.deepEqual(tracks[0]?.trim, probed[0]?.trim)
    assert.equal(isTrimmed(tracks[0]!), true)
    assert.ok(tracks[0]!.trim!.endSeconds < 184.75)
  })

  it('restores YouTube trim provenance in a playlist mixed with existing Yoto uploads', () => {
    const uploaded: PlaylistTrack = source({
      id: 'existing-upload',
      source: 'yoto-upload',
      youtubeId: undefined,
      yotoReuse: {
        trackUrl: 'yoto:#existing-upload', type: 'audio', format: 'opus', duration: 30, fileSize: 500,
      },
    })
    const { tracks } = saveAndReopen([
      ...applySourceTrimAndSplit(source(), { startSeconds: 15, endSeconds: 75 }, 120),
      uploaded,
    ])
    assert.equal(tracks[0]?.youtubeId, 'abcdefghijk')
    assert.deepEqual(tracks[0]?.trim, { startSeconds: 15, endSeconds: 75 })
    assert.equal(tracks[1]?.source, 'yoto-upload')
  })

  it('still ignores provenance when tracks have been removed outside Louis', () => {
    const first = saveAndReopen([
      ...applySourceTrimAndSplit(source(), { startSeconds: 15, endSeconds: 75 }, 120),
      source({ id: 'lmnopqrstuv', youtubeId: 'lmnopqrstuv' }),
    ])
    const changed = { ...first.detail, chapters: first.detail.chapters.slice(1) }
    const restored = cardToPlaylist(changed).tracks[0]!
    assert.equal(restored.source, 'yoto-upload')
    assert.equal(restored.youtubeId, undefined)
    assert.equal(restored.trim, undefined)
  })

  it('uses the source timeline when probing a reopened standalone trim', () => {
    const first = saveAndReopen(applySourceTrimAndSplit(source(), {
      startSeconds: 15, endSeconds: 75,
    }, 120))
    const probed = applyProbedDurations(first.tracks, new Map([['abcdefghijk', 119]]))
    assert.equal(probed[0]?.sourceDurationSeconds, 119)
    assert.equal(probed[0]?.trim?.startSeconds, 15 * 119 / 120)
    assert.equal(probed[0]?.trim?.endSeconds, 75 * 119 / 120)
  })

  it('persists probed timing for every part of a trimmed split group', () => {
    const edited = applySourceTrimAndSplit(source({ duration: 7200 }), {
      startSeconds: 600, endSeconds: 6600,
    }, 7200)
    const probed = applyProbedDurations(edited, new Map([['abcdefghijk', 7190]]))
    const { tracks } = saveAndReopen(probed)
    tracks.forEach((track, index) => {
      assert.equal(track.sourceDurationSeconds, 7190)
      assert.equal(track.split?.sourceDurationSeconds, 7190)
      assert.deepEqual(track.trim, probed[index]?.trim)
      assert.deepEqual(track.split, probed[index]?.split)
    })
  })
})

describe('trim changes versus saved audio', () => {
  const first = saveAndReopen(applySourceTrimAndSplit(source(), {
    startSeconds: 15, endSeconds: 75,
  }, 120))

  it('re-extracts a changed trim even when the Yoto reuse snapshot is still present', () => {
    const changed = [{ ...first.tracks[0]!, trim: { startSeconds: 20, endSeconds: 80 } }]
    assert.equal(buildSavePlan(first.tracks, changed, first.detail).tracks[0]?.kind, 'extract-youtube')
  })

  it('compares both cut endpoints when deciding whether audio is unchanged', () => {
    const changed = [{ ...first.tracks[0]!, trim: { startSeconds: 15.04, endSeconds: 75.08 } }]
    assert.equal(buildSavePlan(first.tracks, changed, first.detail).tracks[0]?.kind, 'extract-youtube')
  })

  it('re-extracts a removed trim even when the Yoto reuse snapshot is still present', () => {
    const changed = [{ ...first.tracks[0]!, trim: undefined }]
    assert.equal(buildSavePlan(first.tracks, changed, first.detail).tracks[0]?.kind, 'extract-youtube')
    const reopened = saveAndReopen(applyProbedDurations(changed, new Map([['abcdefghijk', 120]])), first.tracks, first.detail)
    assert.equal(reopened.tracks[0]?.trim, undefined)
    assert.equal(reopened.tracks[0]?.duration, 120)
  })

  it('does not reuse a different YouTube source under the same row identity', () => {
    const changed = [{ ...first.tracks[0]!, youtubeId: 'lmnopqrstuv' }]
    assert.equal(buildSavePlan(first.tracks, changed, first.detail).tracks[0]?.kind, 'extract-youtube')
  })

  it('preserves row identity and audio when the trim dialog confirms the saved range', () => {
    assert.equal(updateSourceTrimAndSplit(first.tracks, first.tracks[0]!.trim!, 120), first.tracks)
    const scaled = { startSeconds: 15 * 119 / 120, endSeconds: 75 * 119 / 120 }
    assert.equal(updateSourceTrimAndSplit(first.tracks, scaled, 119), first.tracks)
  })

  it('restores the full source when legacy standalone audio has no trim metadata', () => {
    const legacy = [{ ...first.tracks[0]!, trim: undefined, sourceDurationSeconds: undefined }]
    assert.equal(legacy[0]!.duration, 60)
    const restored = updateSourceTrimAndSplit(legacy, null, 120)
    assert.notEqual(restored, legacy)
    assert.equal(restored[0]?.duration, 120)
    assert.equal(restored[0]?.sourceDurationSeconds, 120)
    assert.equal(restored[0]?.yotoReuse, undefined)
    assert.equal(playlistSaveExtractsYoutube(legacy, restored, first.detail), true)
  })

  it('restores the full source when legacy split offsets describe a cut but trim is missing', () => {
    const saved = saveAndReopen(applySourceTrimAndSplit(source({ duration: 7200 }), {
      startSeconds: 600, endSeconds: 6600,
    }, 7200))
    const legacy = saved.tracks.map(track => ({ ...track, trim: undefined, sourceDurationSeconds: undefined }))
    assert.equal(legacy[0]?.split?.sourceDurationSeconds, 7200)
    const restored = updateSourceTrimAndSplit(legacy, null, 7200)
    assert.notEqual(restored, legacy)
    assert.equal(restored[0]?.split?.startSeconds, 0)
    const last = restored.at(-1)!.split!
    assert.equal(last.startSeconds + last.durationSeconds, 7200)
    assert.equal(buildSavePlan(legacy, restored, saved.detail).tracks.every(action => action.kind === 'extract-youtube'), true)
  })

  it('keeps genuinely full-source legacy audio reusable when confirming the full range', () => {
    const saved = saveAndReopen([source()])
    const legacy = saved.tracks.map(track => ({ ...track, sourceDurationSeconds: undefined }))
    assert.equal(updateSourceTrimAndSplit(legacy, null, 120), legacy)
    assert.equal(playlistSaveExtractsYoutube(legacy, legacy, saved.detail), false)
  })

  it('keeps full-source legacy split groups reusable without inventing a trim', () => {
    const saved = saveAndReopen(applySourceTrimAndSplit(source({ duration: 7200 }), null, 7200))
    const legacy = saved.tracks.map(track => ({ ...track, sourceDurationSeconds: undefined }))
    assert.equal(updateSourceTrimAndSplit(legacy, null, 7200), legacy)
    assert.equal(playlistSaveExtractsYoutube(legacy, legacy, saved.detail), false)
  })

  it('does not assume legacy split end offsets are the full source duration', () => {
    const saved = saveAndReopen(applySourceTrimAndSplit(source({ duration: 7200 }), {
      startSeconds: 0, endSeconds: 6000,
    }, 7200))
    const legacy = saved.tracks.map(track => ({
      ...track,
      sourceDurationSeconds: undefined,
      trim: undefined,
      split: { ...track.split!, sourceDurationSeconds: undefined },
    }))
    const restored = updateSourceTrimAndSplit(legacy, null, 7200)
    assert.notEqual(restored, legacy)
    assert.equal(playlistSaveExtractsYoutube(legacy, restored, saved.detail), true)
  })

  it('invalidates audio when the dialog changes or removes the trim', () => {
    for (const trim of [{ startSeconds: 20, endSeconds: 80 }, null]) {
      const changed = updateSourceTrimAndSplit(first.tracks, trim, 120)
      assert.notEqual(changed, first.tracks)
      assert.equal(changed[0]?.yotoReuse, undefined)
      assert.equal(playlistSaveExtractsYoutube(first.tracks, changed, first.detail), true)
    }
  })

  it('keeps unchanged split groups reusable and re-extracts changed split offsets', () => {
    const split = saveAndReopen(applySourceTrimAndSplit(source({ duration: 7200 }), {
      startSeconds: 600, endSeconds: 6600,
    }, 7200))
    assert.equal(updateSourceTrimAndSplit(split.tracks, split.tracks[0]!.trim!, 7200), split.tracks)
    const changed = split.tracks.map(track => ({
      ...track,
      split: { ...track.split!, startSeconds: track.split!.startSeconds + 60 },
    }))
    assert.equal(buildSavePlan(split.tracks, changed, split.detail).tracks.every(action => action.kind === 'extract-youtube'), true)
    const collapsed = updateSourceTrimAndSplit(split.tracks, { startSeconds: 600, endSeconds: 1800 }, 7200)
    assert.equal(collapsed.length, 1)
    assert.equal(collapsed[0]?.split, undefined)
    assert.equal(collapsed[0]?.sourceDurationSeconds, 7200)
    assert.equal(playlistSaveExtractsYoutube(split.tracks, collapsed, split.detail), true)
  })
})

describe('trim manifest compatibility and validation', () => {
  const entry = { chapterKey: '01', trackKey: '01', title: 'Video', youtubeId: 'abcdefghijk' }

  function parseTiming(timing: Record<string, unknown>) {
    return parseProvenance(JSON.stringify({ yotoCards: { version: 1, tracks: [{ ...entry, ...timing }] } }), 'yoto-cards:1')!.tracks[0]!
  }

  it('accepts legacy manifests without inventing trim information', () => {
    assert.deepEqual(parseTiming({}), entry)
    const saved = saveAndReopen([source()])
    saved.detail.metadataNote = buildProvenance([entry]).note
    const legacy = cardToPlaylist(saved.detail).tracks[0]!
    assert.equal(legacy.youtubeId, entry.youtubeId)
    assert.equal(legacy.trim, undefined)
    assert.equal(legacy.sourceDurationSeconds, undefined)
    assert.equal(playlistSaveExtractsYoutube([legacy], [legacy], saved.detail), false)
  })

  it('drops invalid trim ranges while keeping the source identity and valid duration', () => {
    for (const trim of [null, {}, 'bad', { startSeconds: -1, endSeconds: 20 },
      { startSeconds: 20, endSeconds: 10 }, { startSeconds: 10, endSeconds: 130 },
      { startSeconds: '10', endSeconds: 20 }, { startSeconds: 10, endSeconds: null }]) {
      const parsed = parseTiming({ sourceDurationSeconds: 120, trim })
      assert.equal(parsed.youtubeId, entry.youtubeId)
      assert.equal(parsed.sourceDurationSeconds, 120)
      assert.equal(parsed.trim, undefined)
    }
  })

  it('rejects invalid or missing source duration instead of guessing a trim timeline', () => {
    for (const duration of [undefined, null, 0, -1, '120']) {
      const parsed = parseTiming({ sourceDurationSeconds: duration, trim: { startSeconds: 10, endSeconds: 20 } })
      assert.equal(parsed.sourceDurationSeconds, undefined)
      assert.equal(parsed.trim, undefined)
      assert.equal(parsed.youtubeId, entry.youtubeId)
    }
  })

  it('reads legacy split source durations and keeps valid trim data', () => {
    const parsed = parseTiming({
      split: { groupId: 'video', index: 0, count: 2, startSeconds: 600, durationSeconds: 3000, sourceDurationSeconds: 7200 },
      trim: { startSeconds: 600, endSeconds: 6600 },
    })
    assert.equal(parsed.sourceDurationSeconds, 7200)
    assert.deepEqual(parsed.trim, { startSeconds: 600, endSeconds: 6600 })
  })
})
