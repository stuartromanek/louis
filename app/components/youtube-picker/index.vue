<!--
  YouTube Picker — self-contained search/browse/select component.

  Search uses bundled yt-dlp when LOUIS_YOUTUBE_API_KEY is unset.
  A Data API key is recommended (faster search, moderate safeSearch on typed search).
  Server proxy routes: /api/youtube/search, /api/youtube/videos, /api/youtube/playlist, /api/youtube/channel
-->
<script setup lang="ts">
import { useYoutubePicker, YOUTUBE_PICKER_RESULTS_KEY } from './useYoutubePicker'
import YoutubePickerResultsPane from './YoutubePickerResultsPane.vue'
import YoutubePickerSearch from './YoutubePickerSearch.vue'
import { useYoutubeAudioPlayer, YOUTUBE_AUDIO_PLAYER_KEY } from './useYoutubeAudioPlayer'

const props = withDefaults(defineProps<{
  placeholders?: string[]
  maxResults?: number
  embedded?: boolean
}>(), {
  maxResults: 12,
  embedded: false,
})

const DEFAULT_SEARCH_PLACEHOLDERS = [
  'K Pop Demon Hunters',
  'Sesame Street',
  'Warren Zevon',
  'The Beach Boys',
]

const appConfig = useAppConfig()
const { searchPlaceholders: preferredPlaceholders } = useUserPreferences()
const searchPlaceholders = computed(
  () => preferredPlaceholders.value
    ?? props.placeholders
    ?? appConfig.youtubePicker?.searchPlaceholders
    ?? DEFAULT_SEARCH_PLACEHOLDERS,
)

const containerRef = ref<HTMLElement | null>(null)
const audioPlayer = useYoutubeAudioPlayer()
provide(YOUTUBE_AUDIO_PLAYER_KEY, audioPlayer)

const {
  searchProvider,
  query,
  submittedQuery,
  results,
  focusedIndex,
  status,
  errorMessage,
  nextPageToken,
  loadingMore,
  search,
  loadMore,
  selectVideo,
  moveFocus,
  resetSearch,
  playlistSummary,
  skippedUnavailable,
  skippedMissingDuration,
  selectedCount,
  allImportableSelected,
  importableCount,
  playlistMode,
  channelSummary,
  searchSource,
  toggleSelectAll,
} = useYoutubePicker(props.maxResults)

watch(searchProvider, () => audioPlayer.pause())

provide(YOUTUBE_PICKER_RESULTS_KEY, results)

const { showError } = useToast()

watch(errorMessage, (msg, prev) => {
  if (!msg || msg === prev) return
  showError(msg)
})

const resultsPaneMode = computed(() => {
  if (!submittedQuery.value.trim()) return 'initial' as const
  if (status.value === 'loading' && results.value.length === 0) return 'loading' as const
  if (results.value.length === 0) return 'no-results' as const
  return 'results' as const
})

function onSearchSubmit() {
  search()
}

function onClearSearch() {
  resetSearch()
}

function onPlaceholderSearch(term: string) {
  query.value = term
  search()
}

async function onSelect(id: string) {
  await selectVideo(id)
}

function onKeydown(event: KeyboardEvent) {
  if (results.value.length === 0) return
  if (event.target instanceof HTMLInputElement) return

  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowRight':
      event.preventDefault()
      moveFocus(1)
      break
    case 'ArrowUp':
    case 'ArrowLeft':
      event.preventDefault()
      moveFocus(-1)
      break
    case 'Enter':
      if (focusedIndex.value >= 0) {
        event.preventDefault()
        onSelect(results.value[focusedIndex.value]!.id)
      }
      break
  }
}

onMounted(() => {
  containerRef.value?.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  containerRef.value?.removeEventListener('keydown', onKeydown)
  audioPlayer.destroy()
})
</script>

<template>
  <div
    ref="containerRef"
    tabindex="0"
    class="yt-picker"
    :class="embedded ? 'relative flex flex-col gap-2 sm:gap-3 h-full min-h-0' : 'relative'"
  >
    <div :class="embedded ? 'shrink-0' : ''">
      <YoutubePickerSearch
        v-model="query"
        :placeholders="searchPlaceholders"
        :embedded="embedded"
        :clearable="Boolean(submittedQuery.trim())"
        @submit="onSearchSubmit"
        @clear="onClearSearch"
      />
    </div>

    <div :class="embedded ? 'flex flex-1 min-h-0 flex-col overflow-hidden' : ''">
      <div
        v-if="status === 'error'"
        class="type-meta text-maru-red py-4 border-maru rounded-maru bg-maru-red-lighter px-4"
        role="alert"
      >
        <p>{{ errorMessage }}</p>
        <button
          type="button"
          class="maru-button maru-button--sm bg-maru-white text-maru-black mt-3"
          @click="onSearchSubmit"
        >
          <span class="maru-button__label">Try again</span>
        </button>
      </div>

      <YoutubePickerResultsPane
        v-else
        :mode="resultsPaneMode"
        :query="submittedQuery"
        :placeholders="searchPlaceholders"
        :results="results"
        :focused-index="focusedIndex"
        :next-page-token="nextPageToken"
        :loading-more="loadingMore"
        :playlist="playlistSummary"
        :channel="channelSummary"
        :search-source="searchSource"
        :search-provider="searchProvider"
        :skipped-unavailable="skippedUnavailable"
        :skipped-missing-duration="skippedMissingDuration"
        :selected-count="selectedCount"
        :all-importable-selected="allImportableSelected"
        :importable-count="importableCount"
        :playlist-mode="playlistMode"
        :fill="embedded"
        @search="onPlaceholderSearch"
        @select="onSelect"
        @toggle-select-all="toggleSelectAll"
        @load-more="loadMore"
      />
    </div>
  </div>
</template>
