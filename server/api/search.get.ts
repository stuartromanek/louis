import { DEFAULT_SEARCH_PROVIDER, isSearchProvider } from '../../shared/searchProviders'
import { discoverYoutubeSearch } from '../utils/youtube-discovery'
import { searchYoutubeMusic } from '../utils/youtube-music-search'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const source = query.source ?? DEFAULT_SEARCH_PROVIDER
  if (!isSearchProvider(source)) {
    throw createError({ statusCode: 400, message: 'Unsupported search source.' })
  }
  const q = String(query.q ?? '').trim()
  if (!q) throw createError({ statusCode: 400, message: 'A search query is required.' })
  const pageToken = query.pageToken ? String(query.pageToken) : undefined
  const requestedSize = Number(query.maxResults ?? 12)
  const maxResults = Number.isFinite(requestedSize) ? Math.max(1, Math.min(50, Math.floor(requestedSize))) : 12
  const options = { q, pageToken, maxResults }
  return source === 'youtube-music'
    ? await searchYoutubeMusic(event, options)
    : await discoverYoutubeSearch(event, options)
})
