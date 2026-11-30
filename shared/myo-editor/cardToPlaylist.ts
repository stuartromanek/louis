import type { PlaylistTrack, ProvenanceTrackEntry, TrackSource, YotoCardDetail, YotoTrackDetail } from './types.ts'
import { buildManifestLookupForCard, parseProvenance } from './parseProvenance.ts'

import { extractYoutubeIdFromUrl } from './youtubeUrl.ts'
import { playlistRowId } from './playlistRowId.ts'
import { mediaIdFromIcon16x16, resolveTrackIcon } from './trackArt.ts'
import { flattenCardTracks } from './trackLookup.ts'
import { toYotoTrackReuseSnapshot } from './yotoTrackPayload.ts'
import { sanitizeSplitGrouping } from './splitTrack.ts'

type ClassifiedTrack = YotoTrackDetail & {
  source: TrackSource
  youtubeId?: string
  split?: PlaylistTrack['split']
  trim?: PlaylistTrack['trim']
  sourceDurationSeconds?: number
}

const SOURCE_LABELS: Record<TrackSource, string> = {
  'app-youtube': 'YouTube',
  'youtube-url': 'YouTube URL',
  'yoto-upload': 'Yoto upload',
  stream: 'Stream',
  unknown: 'Unknown',
}

export function yotoTrackId(chapterKey: string, trackKey: string): string {
  return `yoto:${chapterKey}:${trackKey}`
}

function classifyTrack(
  track: YotoTrackDetail,
  manifestLookup: Map<string, ProvenanceTrackEntry>,
): ClassifiedTrack {
  const manifestEntry = manifestLookup.get(`${track.chapterKey}:${track.trackKey}`)
  if (manifestEntry) {
    return {
      ...track,
      source: 'app-youtube',
      youtubeId: manifestEntry.youtubeId,
      title: manifestEntry.title || track.title,
      split: manifestEntry.split,
      trim: manifestEntry.trim,
      sourceDurationSeconds: manifestEntry.sourceDurationSeconds,
    }
  }

  const youtubeId = extractYoutubeIdFromUrl(track.trackUrl)
  if (youtubeId) {
    return {
      ...track,
      source: 'youtube-url',
      youtubeId,
    }
  }

  if (track.trackUrl?.startsWith('yoto:#')) {
    return {
      ...track,
      source: 'yoto-upload',
    }
  }

  if (track.type === 'stream') {
    return {
      ...track,
      source: 'stream',
    }
  }

  return {
    ...track,
    source: 'unknown',
  }
}

function formatDurationMinutes(seconds: number): string {
  if (!seconds) return ''
  return `${Math.round(seconds / 60)} min`
}

function buildSubtitle(
  source: TrackSource,
  duration: number,
  channel?: string,
): string {
  const parts: string[] = []
  if (channel) {
    parts.push(channel)
  }
  else {
    parts.push(SOURCE_LABELS[source])
  }
  const durationLabel = formatDurationMinutes(duration)
  if (durationLabel) {
    parts.push(durationLabel)
  }
  return parts.join(' · ')
}

function classifiedTrackToPlaylistTrack(
  track: ClassifiedTrack,
  iconPreviewByMediaId: Map<string, string>,
): PlaylistTrack {
  const base = {
    title: track.title,
    subtitle: '',
    thumbnailUrl: '',
    source: track.source,
    youtubeId: track.youtubeId,
    chapterKey: track.chapterKey,
    trackKey: track.trackKey,
    duration: track.duration || undefined,
    chapterDisplay: track.chapterDisplay,
    yotoReuse: toYotoTrackReuseSnapshot(track),
    split: track.split,
    trim: track.trim,
    sourceDurationSeconds: track.sourceDurationSeconds,
  }

  const withPreview = (row: PlaylistTrack): PlaylistTrack => {
    const icon = resolveTrackIcon(row).icon16x16
    const mediaId = mediaIdFromIcon16x16(icon)
    if (!mediaId) return row
    const preview = iconPreviewByMediaId.get(mediaId)
    // Only set a real catalog URL — never invent a CDN host (breaks after reload).
    if (!preview) return row
    return { ...row, iconPreviewUrl: preview }
  }

  if (track.source === 'app-youtube' && track.youtubeId) {
    const rowId = playlistRowId({
      chapterKey: track.chapterKey,
      trackKey: track.trackKey,
      id: track.youtubeId,
    })
    return withPreview({
      ...base,
      id: rowId,
      title: track.title,
      subtitle: buildSubtitle(track.source, track.duration),
    })
  }

  return withPreview({
    ...base,
    id: playlistRowId({
      chapterKey: track.chapterKey,
      trackKey: track.trackKey,
      id: yotoTrackId(track.chapterKey, track.trackKey),
    }),
    subtitle: buildSubtitle(track.source, track.duration),
  })
}

export interface CardToPlaylistResult {
  tracks: PlaylistTrack[]
  isPodcast: boolean
}

export function cardToPlaylist(
  detail: YotoCardDetail,
  iconPreviewByMediaId: Map<string, string> = new Map(),
): CardToPlaylistResult {
  const isPodcast = Boolean(detail.feedUrl?.trim())
  const flat = flattenCardTracks(detail)
  const manifest = parseProvenance(detail.metadataNote, detail.contentVersion)
  const manifestLookup = buildManifestLookupForCard(manifest, flat.length)
  const classified = flat.map(track =>
    classifyTrack(track, manifestLookup),
  )

  return {
    tracks: sanitizeSplitGrouping(
      classified.map(track =>
        classifiedTrackToPlaylistTrack(track, iconPreviewByMediaId),
      ),
    ),
    isPodcast,
  }
}
