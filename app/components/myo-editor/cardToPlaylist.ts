import type { YotoCardDetail } from '#shared/myo-editor/types'
import { cardToPlaylist as mapCardToPlaylist } from '#shared/myo-editor/cardToPlaylist'
export { yotoTrackId } from '#shared/myo-editor/cardToPlaylist'

let iconPreviewCache: { map: Map<string, string>; at: number } | null = null
const ICON_CACHE_MS = 5 * 60 * 1000

async function fetchIconPreviewMap(): Promise<Map<string, string>> {
  if (iconPreviewCache && Date.now() - iconPreviewCache.at < ICON_CACHE_MS) {
    return iconPreviewCache.map
  }

  const map = new Map<string, string>()

  const merge = (icons: Array<{ mediaId: string; url: string | null }> | undefined) => {
    for (const icon of icons ?? []) {
      if (icon.mediaId && icon.url && !map.has(icon.mediaId)) {
        map.set(icon.mediaId, icon.url)
      }
    }
  }

  const [publicResult, userResult] = await Promise.allSettled([
    $fetch<{ icons: Array<{ mediaId: string; url: string | null }> }>('/api/yoto/icons/public'),
    $fetch<{ icons: Array<{ mediaId: string; url: string | null }> }>('/api/yoto/icons/mine'),
  ])

  if (publicResult.status === 'fulfilled') merge(publicResult.value.icons)
  if (userResult.status === 'fulfilled') merge(userResult.value.icons)

  iconPreviewCache = { map, at: Date.now() }
  return map
}

export async function cardToPlaylist(detail: YotoCardDetail) {
  return mapCardToPlaylist(detail, await fetchIconPreviewMap())
}
