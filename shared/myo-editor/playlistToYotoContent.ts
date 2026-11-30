import type {
  PlaylistTrack,
  ProvenanceTrackEntry,
  SaveTrackAction,
  TranscodedAudioResult,
  YotoTrackPayload,
} from './types'
import { buildProvenance } from './parseProvenance.ts'
import { resolveDisplayIcon, toYotoTrackPayload } from './yotoTrackPayload.ts'
import {
  normalizeYotoAudioFormat,
  yotoChannelsOrStereo,
} from './transcodedTrackDefaults.ts'

const TRACK_KEY = '01'

function padKey(index: number): string {
  return String(index + 1).padStart(2, '0')
}

function trackFromTranscoded(
  title: string,
  overlayLabel: string,
  transcoded: TranscodedAudioResult,
  display?: { icon16x16: string | null },
): YotoTrackPayload {
  const info = transcoded.transcodedInfo
  return {
    key: TRACK_KEY,
    title,
    trackUrl: `yoto:#${transcoded.transcodedSha256}`,
    type: 'audio',
    format: normalizeYotoAudioFormat(info.format),
    duration: info.duration ?? 0,
    fileSize: info.fileSize ?? 0,
    overlayLabel,
    channels: yotoChannelsOrStereo(info.channels),
    display: resolveDisplayIcon(display),
  }
}

function displaysForPlaylistTrack(playlistTrack: PlaylistTrack) {
  const trackDisplay = playlistTrack.yotoReuse?.display
  const chapterDisplay = playlistTrack.chapterDisplay
  return {
    chapter: resolveDisplayIcon(chapterDisplay, trackDisplay),
    track: resolveDisplayIcon(trackDisplay, chapterDisplay),
  }
}

export interface BuiltYotoContent {
  chapters: Array<{
    key: string
    title: string
    overlayLabel: string
    tracks: YotoTrackPayload[]
    display: { icon16x16: string | null }
  }>
  note: string
  contentVersion: string
  totalDuration: number
  totalFileSize: number
}

export function playlistToYotoContent(
  cardTitle: string,
  playlist: PlaylistTrack[],
  plan: SaveTrackAction[],
  uploadedByIndex: Map<number, TranscodedAudioResult>,
  _options?: {
    existingMetadataNote?: string | null
    existingContentVersion?: string | null
  },
): BuiltYotoContent {
  const chapters: BuiltYotoContent['chapters'] = []
  const provenanceInputs: ProvenanceTrackEntry[] = []

  let totalDuration = 0
  let totalFileSize = 0

  for (let i = 0; i < playlist.length; i++) {
    const playlistTrack = playlist[i]!
    const action = plan[i]
    const chapterKey = padKey(i)
    const chapterOverlayLabel = String(i + 1)

    if (!action) {
      throw new Error(`Missing save plan for track "${playlistTrack.title}"`)
    }

    let payload: YotoTrackPayload

    const displays = displaysForPlaylistTrack(playlistTrack)

    if (action.kind === 'extract-youtube') {
      const transcoded = uploadedByIndex.get(i)
      if (!transcoded) {
        throw new Error(`Missing upload result for track "${playlistTrack.title}"`)
      }
      payload = trackFromTranscoded(
        playlistTrack.title,
        chapterOverlayLabel,
        transcoded,
        displays.track,
      )
      provenanceInputs.push({
        chapterKey,
        trackKey: TRACK_KEY,
        title: playlistTrack.title,
        youtubeId: action.youtubeId,
        split: playlistTrack.split ?? action.split,
        sourceDurationSeconds: playlistTrack.sourceDurationSeconds
          ?? playlistTrack.split?.sourceDurationSeconds
          ?? action.split?.sourceDurationSeconds
          ?? (playlistTrack.split || action.split ? undefined : playlistTrack.duration),
        trim: playlistTrack.trim,
      })
    }
    else if (action.kind === 'reuse-yoto' || action.kind === 'passthrough-stream') {
      payload = {
        ...toYotoTrackPayload(
          action.snapshot,
          playlistTrack.title,
          TRACK_KEY,
          chapterOverlayLabel,
        ),
        display: displays.track,
      }
      if (action.kind === 'reuse-yoto' && playlistTrack.youtubeId) {
        provenanceInputs.push({
          chapterKey,
          trackKey: TRACK_KEY,
          title: playlistTrack.title,
          youtubeId: playlistTrack.youtubeId,
          split: playlistTrack.split,
          sourceDurationSeconds: playlistTrack.sourceDurationSeconds,
          trim: playlistTrack.trim,
        })
      }
    }
    else {
      throw new Error(`Cannot build content for unsupported track "${playlistTrack.title}"`)
    }

    totalDuration += payload.duration ?? 0
    totalFileSize += payload.fileSize ?? 0

    chapters.push({
      key: chapterKey,
      title: playlistTrack.title,
      overlayLabel: chapterOverlayLabel,
      tracks: [payload],
      display: displays.chapter,
    })
  }

  const provenance = buildProvenance(provenanceInputs, playlist.length)

  return {
    chapters,
    note: provenance.note,
    contentVersion: provenance.contentVersion,
    totalDuration,
    totalFileSize,
  }
}
