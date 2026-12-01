<script setup lang="ts">
import { SEARCH_PROVIDERS, type SearchProvider } from '#shared/searchProviders'

const { searchProvider, setSearchProvider } = useUserPreferences()
const { playEvent } = useUiSound()

function selectProvider(provider: SearchProvider) {
  if (searchProvider.value === provider) return
  setSearchProvider(provider)
  playEvent('buttonClick')
}
</script>

<template>
  <div class="search-source-switcher" role="group" aria-label="Search source">
    <button
      v-for="provider in SEARCH_PROVIDERS"
      :key="provider.id"
      type="button"
      class="search-source-switcher__button"
      :aria-pressed="searchProvider === provider.id"
      @click="selectProvider(provider.id)"
    >
      {{ provider.label }}
    </button>
  </div>
</template>

<style scoped>
.search-source-switcher {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}
.search-source-switcher__button {
  border: 2px solid var(--color-maru-black);
  border-radius: calc(var(--radius-maru) - 3px);
  background: var(--color-maru-blue-lighter);
  color: var(--color-maru-black);
  font-family: var(--font-maru);
  font-size: 0.85rem;
  padding: 0.3rem 0.6rem;
  white-space: nowrap;
  cursor: pointer;
}
.search-source-switcher__button[aria-pressed='true'] {
  background: var(--color-maru-yellow-light);
  box-shadow: 2px 2px 0 var(--color-maru-black);
}
@media (pointer: coarse) {
  .search-source-switcher__button { min-height: 44px; }
}
</style>
