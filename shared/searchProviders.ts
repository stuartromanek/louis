export const SEARCH_PROVIDERS = [
  { id: 'youtube', label: 'YouTube' },
  { id: 'youtube-music', label: 'YT Music' },
] as const

export type SearchProvider = typeof SEARCH_PROVIDERS[number]['id']
export const DEFAULT_SEARCH_PROVIDER: SearchProvider = 'youtube'

export function isSearchProvider(value: unknown): value is SearchProvider {
  return SEARCH_PROVIDERS.some(provider => provider.id === value)
}

export function normalizeSearchProvider(value: unknown): SearchProvider {
  return isSearchProvider(value) ? value : DEFAULT_SEARCH_PROVIDER
}

/** Search pages can overlap as upstream rankings change. Playlist imports retain duplicates. */
export function appendSearchResults<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const seen = new Set(current.map(item => item.id))
  return [...current, ...incoming.filter(item => {
    if (seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })]
}
