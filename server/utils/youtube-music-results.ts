import { createError } from 'h3'
import type { YoutubeSearchVideoItem } from './youtube-search.ts'
import { mapYtdlpEntryToSearchItem, type YtdlpDump } from './youtube-ytdlp-map.ts'
import { isListableYoutubeSearchResult } from '../../shared/myo-editor/youtubePlaylistImport.ts'
import { appendSearchResults } from '../../shared/searchProviders.ts'

const PAGE_PREFIX = 'ytmusic:'

export function youtubeMusicSearchRequest(q: string, pageToken: string | undefined, maxResults: number) {
  const start = pageToken ? Number(pageToken.slice(PAGE_PREFIX.length)) : 1
  if (pageToken && (!pageToken.startsWith(PAGE_PREFIX) || !Number.isSafeInteger(start) || start < 1)) {
    throw createError({ statusCode: 400, message: 'Invalid YT Music page token. Run the search again.' })
  }
  const end = start + maxResults - 1
  return {
    start,
    cacheKey: `ytmusic-search:${q}:${start}:${maxResults}`,
    args: [
      '--flat-playlist', '--playlist-start', String(start), '--playlist-end', String(end),
      '--', `https://music.youtube.com/search?q=${encodeURIComponent(q)}#songs`,
    ],
  }
}

/** Fill flat music-search stubs before applying Louis's duration requirement. */
export async function enrichYoutubeMusicPage(
  entries: YtdlpDump[],
  loadDetails: (ids: string[]) => Promise<{ items: YoutubeSearchVideoItem[] }>,
): Promise<YoutubeSearchVideoItem[]> {
  const candidates = appendSearchResults([], entries.flatMap(entry => {
    const item = mapYtdlpEntryToSearchItem(entry)
    return item ? [item] : []
  }))
  const missing = candidates.filter(item => !isListableYoutubeSearchResult(item) || !item.channelTitle)
  if (!missing.length) return candidates

  let details: YoutubeSearchVideoItem[]
  try {
    details = (await loadDetails(missing.map(item => item.id))).items
  }
  catch (error) {
    // The discovery runner uses 404 for private/unavailable videos. A bot wall,
    // timeout, or network outage affects the whole batch: do not amplify it into
    // another lookup per song.
    if (!error || typeof error !== 'object' || !('statusCode' in error) || error.statusCode !== 404) throw error
    // A removed/restricted track must not discard a whole page. The existing
    // yt-dlp runner bounds concurrent lookups. Preserve the upstream error if
    // every lookup fails instead of presenting a misleading empty search.
    if (missing.length === 1) {
      if (candidates.some(isListableYoutubeSearchResult)) return candidates.filter(isListableYoutubeSearchResult)
      throw error
    }
    const individual = await Promise.allSettled(missing.map(item => loadDetails([item.id])))
    const fulfilled = individual.filter(result => result.status === 'fulfilled')
    if (!fulfilled.length && !candidates.some(isListableYoutubeSearchResult)) throw error
    details = fulfilled.flatMap(result => result.value.items)
  }
  const byId = new Map(details.map(item => [item.id, item]))
  return candidates.map(item => {
    const detail = byId.get(item.id)
    // Keep the search response small: detail lookups can also carry descriptions.
    return {
      ...item,
      title: detail?.title || item.title,
      channelTitle: detail?.channelTitle || item.channelTitle,
      thumbnailUrl: detail?.thumbnailUrl || item.thumbnailUrl,
      publishedAt: detail?.publishedAt || item.publishedAt,
      duration: detail?.duration ?? item.duration,
      durationSeconds: detail?.durationSeconds ?? item.durationSeconds,
      artist: detail?.artist || item.artist,
      album: detail?.album || item.album,
    }
  }).filter(isListableYoutubeSearchResult)
}

export function youtubeMusicNextPage(start: number, rawCount: number, pageSize: number): string | undefined {
  return rawCount >= pageSize ? `${PAGE_PREFIX}${start + rawCount}` : undefined
}
