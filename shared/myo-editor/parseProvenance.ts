import type { ProvenanceTrackEntry, YotoCardsManifest } from './types.ts'
import { YOTO_CARDS_CONTENT_VERSION } from './types.ts'
import { isValidTrackSplit } from './splitTrack.ts'

interface NotePayload {
  yotoCards?: {
    version?: number
    trackCount?: number
    tracks?: ProvenanceTrackEntry[]
  }
}

export function parseProvenance(
  note: string | null | undefined,
  contentVersion: string | null | undefined,
): YotoCardsManifest | null {
  if (!note?.trim()) return null

  let parsed: NotePayload
  try {
    parsed = JSON.parse(note) as NotePayload
  }
  catch {
    return null
  }

  const yotoCards = parsed?.yotoCards
  if (!yotoCards || typeof yotoCards.version !== 'number') {
    return null
  }

  if (contentVersion && contentVersion !== YOTO_CARDS_CONTENT_VERSION) {
    // Still accept manifest if note is valid; version is advisory
  }

  const tracks = Array.isArray(yotoCards.tracks)
    ? yotoCards.tracks.filter(isValidProvenanceEntry).map(normalizeProvenanceEntry)
    : []

  if (tracks.length === 0 && yotoCards.version !== 1) {
    return null
  }

  return {
    version: yotoCards.version,
    ...(typeof yotoCards.trackCount === 'number'
      && Number.isInteger(yotoCards.trackCount) && yotoCards.trackCount >= tracks.length
      ? { trackCount: yotoCards.trackCount }
      : {}),
    tracks,
  }
}

function isValidProvenanceEntry(entry: unknown): entry is ProvenanceTrackEntry {
  if (!entry || typeof entry !== 'object') return false
  const e = entry as ProvenanceTrackEntry
  return Boolean(
    e.chapterKey
    && e.trackKey
    && e.youtubeId
    && e.title,
  )
}

function normalizeProvenanceEntry(entry: ProvenanceTrackEntry): ProvenanceTrackEntry {
  const split = isValidTrackSplit(entry.split) ? entry.split : undefined
  const duration = entry.sourceDurationSeconds ?? split?.sourceDurationSeconds
  const sourceDurationSeconds = typeof duration === 'number' && Number.isFinite(duration) && duration > 0
    ? duration
    : undefined
  const result: ProvenanceTrackEntry = {
    chapterKey: entry.chapterKey,
    trackKey: entry.trackKey,
    youtubeId: entry.youtubeId,
    title: entry.title,
  }
  if (split) result.split = { ...split }
  if (sourceDurationSeconds) result.sourceDurationSeconds = sourceDurationSeconds
  const trim = entry.trim
  if (trim && sourceDurationSeconds
    && Number.isFinite(trim.startSeconds) && Number.isFinite(trim.endSeconds)
    && trim.startSeconds >= 0 && trim.endSeconds > trim.startSeconds
    && trim.endSeconds <= sourceDurationSeconds) {
    result.trim = { startSeconds: trim.startSeconds, endSeconds: trim.endSeconds }
  }
  return result
}

export function manifestLookupKey(chapterKey: string, trackKey: string): string {
  return `${chapterKey}:${trackKey}`
}

export function buildManifestLookup(
  manifest: YotoCardsManifest | null,
): Map<string, ProvenanceTrackEntry> {
  const map = new Map<string, ProvenanceTrackEntry>()
  if (!manifest) return map

  for (const entry of manifest.tracks) {
    map.set(manifestLookupKey(entry.chapterKey, entry.trackKey), entry)
  }
  return map
}

/**
 * Chapter keys are reindexed on save (01, 02, …). A stale metadata note still
 * maps old keys (e.g. deleted track 01:01) onto the new first chapter.
 * Only apply the manifest when its saved total matches the card. Legacy
 * manifests have no total and must have an entry for every card track.
 */
export function buildManifestLookupForCard(
  manifest: YotoCardsManifest | null,
  trackCount: number,
): Map<string, ProvenanceTrackEntry> {
  if (!manifest || (manifest.trackCount ?? manifest.tracks.length) !== trackCount) {
    return new Map()
  }
  return buildManifestLookup(manifest)
}

export function buildProvenance(
  tracks: ProvenanceTrackEntry[],
  trackCount?: number,
): { note: string; contentVersion: string } {
  const payload = {
    yotoCards: {
      version: 1,
      ...(trackCount === undefined ? {} : { trackCount }),
      tracks: tracks.map(normalizeProvenanceEntry),
    },
  }

  return {
    note: JSON.stringify(payload),
    contentVersion: YOTO_CARDS_CONTENT_VERSION,
  }
}
