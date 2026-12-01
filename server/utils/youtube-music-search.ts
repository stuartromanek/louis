import type { H3Event } from 'h3'
import { discoverYoutubeVideos } from './youtube-discovery'
import { rememberYoutubeCache } from './youtube'
import { runYtdlpJson } from './youtube-ytdlp-json'
import { unwrapYtdlpEntries } from './youtube-ytdlp-map'
import { enrichYoutubeMusicPage, youtubeMusicNextPage, youtubeMusicSearchRequest } from './youtube-music-results'

export async function searchYoutubeMusic(
  event: H3Event,
  options: { q: string, pageToken?: string, maxResults: number },
) {
  const request = youtubeMusicSearchRequest(options.q, options.pageToken, options.maxResults)
  return rememberYoutubeCache(request.cacheKey, async () => {
    const dump = await runYtdlpJson({ event, args: request.args, cacheKey: request.cacheKey })
    const entries = unwrapYtdlpEntries(dump).slice(0, options.maxResults)
    const items = await enrichYoutubeMusicPage(entries, ids => discoverYoutubeVideos(event, ids))
    return {
      items,
      nextPageToken: youtubeMusicNextPage(request.start, entries.length, options.maxResults),
    }
  })
}
