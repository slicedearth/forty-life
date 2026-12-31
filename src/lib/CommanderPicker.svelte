<script lang="ts">
  import { onDestroy } from 'svelte'
  import { CircleAlert, LoaderCircle, RefreshCw, SearchX, X } from '@lucide/svelte'
  import type { CommanderCard, PartnerMode } from './types'
  import {
    searchCommanders,
    searchSecondaryCommander,
    secondaryKindFor,
    fetchCardByExactName,
    type SecondarySearchKind,
  } from './scryfall'

  interface Props {
    value: CommanderCard[]
    onChange: (cards: CommanderCard[]) => void
    showDisclosure?: boolean
  }

  const { value, onChange, showDisclosure = true }: Props = $props()

  type SearchStatus = 'idle' | 'empty' | 'error' | 'offline'

  const PARTNER_LABELS: Record<Exclude<PartnerMode, null>, string> = {
    partner: 'Partner',
    'partner-with': 'Partner with',
    background: 'Background',
    'friends-forever': 'Friends forever',
    'doctors-companion': "Doctor's companion",
    'time-lord-doctor': 'Time Lord Doctor',
  }

  const SECONDARY_PLACEHOLDERS: Record<SecondarySearchKind, string> = {
    background: 'Search background (optional)…',
    'time-lord-doctor': 'Search Time Lord Doctor (optional)…',
    'doctors-companion': "Search Doctor's companion (optional)…",
    partner: 'Search partner (optional)…',
    'friends-forever': 'Search partner (optional)…',
  }

  let primaryQuery = $state('')
  let primarySuggestions = $state<CommanderCard[]>([])
  let primaryLoading = $state(false)
  let primaryStatus = $state<SearchStatus>('idle')
  let primaryDebounce: ReturnType<typeof setTimeout>
  let primaryRequest = 0
  let primaryController: AbortController | null = null

  let secondaryQuery = $state('')
  let secondarySuggestions = $state<CommanderCard[]>([])
  let secondaryLoading = $state(false)
  let secondaryStatus = $state<SearchStatus>('idle')
  let secondaryDebounce: ReturnType<typeof setTimeout>
  let secondaryRequest = 0
  let secondaryController: AbortController | null = null
  let selectionGeneration = 0
  let selectionSnapshot: string | undefined
  let destroyed = false

  const primary = $derived(value[0] ?? null)
  const secondary = $derived(value[1] ?? null)
  const secondaryKind = $derived(secondaryKindFor(primary?.partnerMode ?? null))

  function hideBrokenImage(event: Event) {
    ;(event.currentTarget as HTMLImageElement).hidden = true
  }

  $effect(() => {
    const snapshot = selectionKey(value)
    if (snapshot === selectionSnapshot) return
    selectionSnapshot = snapshot
    resetSelectionWork()
    primaryQuery = value[0]?.name ?? ''
    secondaryQuery = value[1]?.name ?? ''
  })

  function resetPrimarySearch() {
    clearTimeout(primaryDebounce)
    primaryRequest++
    primaryController?.abort()
    primaryController = null
    primaryLoading = false
    primarySuggestions = []
    primaryStatus = 'idle'
  }

  function resetSecondarySearch() {
    clearTimeout(secondaryDebounce)
    secondaryRequest++
    secondaryController?.abort()
    secondaryController = null
    secondaryLoading = false
    secondarySuggestions = []
    secondaryStatus = 'idle'
  }

  function resetSelectionWork() {
    selectionGeneration++
    resetPrimarySearch()
    resetSecondarySearch()
  }

  function publishSelection(cards: CommanderCard[]) {
    // Our own prop echo must not cancel the pairing lookup started by this selection.
    selectionSnapshot = selectionKey(cards)
    onChange(cards)
  }

  function selectionKey(cards: CommanderCard[]): string {
    return JSON.stringify(cards.map(card => [card.name, card.imageUrl, card.partnerMode, card.partnerWithName]))
  }

  function onPrimaryInput() {
    resetSelectionWork()
    secondaryQuery = secondary?.name ?? ''
    const request = primaryRequest
    const query = primaryQuery
    if (!query.trim()) return
    primaryLoading = true
    primaryDebounce = setTimeout(async () => {
      if (destroyed || request !== primaryRequest) return
      const controller = new AbortController()
      primaryController = controller
      const isCurrent = () => !destroyed && request === primaryRequest && !controller.signal.aborted
      try {
        const results = await searchCommanders(query, controller.signal)
        if (!isCurrent()) return
        primarySuggestions = results
        primaryStatus = results.length > 0 ? 'idle' : 'empty'
      } catch {
        if (!isCurrent()) return
        primarySuggestions = []
        primaryStatus = navigator.onLine === false ? 'offline' : 'error'
      } finally {
        if (isCurrent()) {
          primaryLoading = false
          primaryController = null
        }
      }
    }, 300)
  }

  async function pickPrimary(card: CommanderCard) {
    resetSelectionWork()
    primaryQuery = card.name
    secondaryQuery = ''
    publishSelection([card])
    if (destroyed) return

    if (card.partnerMode === 'partner-with' && card.partnerWithName) {
      const generation = selectionGeneration
      const request = secondaryRequest
      const controller = new AbortController()
      secondaryController = controller
      secondaryLoading = true
      const isCurrent = () => !destroyed && generation === selectionGeneration
        && request === secondaryRequest && !controller.signal.aborted
      try {
        const partner = await fetchCardByExactName(card.partnerWithName, controller.signal)
        if (!isCurrent()) return
        secondaryQuery = partner?.name ?? ''
        secondaryStatus = partner ? 'idle' : 'empty'
        if (partner) publishSelection([card, partner])
      } catch {
        if (!isCurrent()) return
        secondaryStatus = 'error'
      } finally {
        if (isCurrent()) {
          secondaryLoading = false
          secondaryController = null
        }
      }
    }
  }

  function clearPrimary() {
    resetSelectionWork()
    primaryQuery = ''
    secondaryQuery = ''
    publishSelection([])
  }

  function onSecondaryInput() {
    resetSecondarySearch()
    const request = secondaryRequest
    const generation = selectionGeneration
    const query = secondaryQuery
    if (!query.trim() || !secondaryKind) return
    const kind = secondaryKind
    secondaryLoading = true
    secondaryDebounce = setTimeout(async () => {
      if (destroyed || generation !== selectionGeneration || request !== secondaryRequest) return
      const controller = new AbortController()
      secondaryController = controller
      const isCurrent = () => !destroyed && generation === selectionGeneration
        && request === secondaryRequest && !controller.signal.aborted
      try {
        const results = await searchSecondaryCommander(kind, query, controller.signal)
        if (!isCurrent()) return
        secondarySuggestions = results
        secondaryStatus = results.length > 0 ? 'idle' : 'empty'
      } catch {
        if (!isCurrent()) return
        secondarySuggestions = []
        secondaryStatus = navigator.onLine === false ? 'offline' : 'error'
      } finally {
        if (isCurrent()) {
          secondaryLoading = false
          secondaryController = null
        }
      }
    }, 300)
  }

  function pickSecondary(card: CommanderCard) {
    if (!primary) return
    resetSelectionWork()
    primaryQuery = primary.name
    secondaryQuery = card.name
    publishSelection([primary, card])
  }

  function clearSecondary() {
    resetSelectionWork()
    primaryQuery = primary?.name ?? ''
    secondaryQuery = ''
    if (primary) publishSelection([primary])
  }

  onDestroy(() => {
    destroyed = true
    resetSelectionWork()
  })
</script>

<div class="flex flex-col gap-2">
  <div class="relative">
    <div class="flex items-center gap-2">
      {#if primary}
        <img
          src={primary.imageUrl}
          alt=""
          class="h-10 w-10 flex-shrink-0 rounded-md object-cover"
          onerror={hideBrokenImage}
        />
      {/if}
      <input
        type="text"
        bind:value={primaryQuery}
        oninput={onPrimaryInput}
        aria-label="Search for a commander"
        maxlength="120"
        autocomplete="off"
        placeholder="Search commander…"
        class="min-h-11 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/10 px-3 py-2 text-sm text-white placeholder:text-gray-500 focus:border-accent focus:outline-none"
      />
      {#if primaryLoading}
        <LoaderCircle size={16} class="flex-shrink-0 animate-spin text-gray-500" aria-label="Searching" />
      {/if}
      {#if primaryQuery || primary}
        <button
          type="button"
          aria-label="Clear commander"
          class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-accent"
          onclick={clearPrimary}
        >
          <X size={16} strokeWidth={2.25} />
        </button>
      {/if}
    </div>

    {#if primarySuggestions.length > 0}
      <ul class="absolute inset-x-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-lg border border-white/15 bg-surface shadow-xl">
        {#each primarySuggestions as card (card.name)}
          <li>
            <button
              type="button"
              class="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm text-white hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none"
              onclick={() => pickPrimary(card)}
            >
              <span class="flex-1 truncate">{card.name}</span>
              {#if card.partnerMode}
                <span class="flex-shrink-0 rounded-full bg-accent/20 px-2 py-0.5 text-[10px] font-semibold text-accent">
                  {PARTNER_LABELS[card.partnerMode]}
                </span>
              {/if}
            </button>
          </li>
        {/each}
      </ul>
    {:else if primaryStatus === 'empty'}
      <p class="search-status text-white/45" role="status">
        <SearchX size={14} strokeWidth={2.25} /> No commander art found
      </p>
    {:else if primaryStatus === 'offline' || primaryStatus === 'error'}
      <p class="search-status text-red-300" role="alert">
        <CircleAlert size={14} strokeWidth={2.25} />
        {primaryStatus === 'offline' ? 'Offline. Art search needs a connection.' : 'Scryfall is unavailable. Try again.'}
      </p>
    {/if}
  </div>

  {#if primary?.partnerMode === 'partner-with'}
    <div class="flex flex-wrap items-center gap-2 pl-2 text-xs text-gray-400">
      {#if secondaryLoading}
        Loading partner…
      {:else if secondary}
        <img
          src={secondary.imageUrl}
          alt=""
          class="h-7 w-7 flex-shrink-0 rounded object-cover"
          onerror={hideBrokenImage}
        />
        <span class="min-w-0 flex-1 truncate">Partners with {secondary.name}</span>
        <button type="button" aria-label="Remove partner" class="flex h-9 w-9 items-center justify-center rounded-full text-gray-500 hover:bg-white/10 hover:text-white" onclick={clearSecondary}>
          <X size={14} strokeWidth={2.25} />
        </button>
      {:else if secondaryStatus === 'empty'}
        <span class="flex items-center gap-1.5 text-white/45" role="status">
          <SearchX size={13} strokeWidth={2.25} /> Paired commander not found
        </span>
      {:else if secondaryStatus === 'error'}
        <span class="flex items-center gap-1.5 text-red-300" role="alert">
          <CircleAlert size={13} strokeWidth={2.25} /> Paired commander unavailable
        </span>
        <button
          type="button"
          aria-label="Retry pairing suggestion"
          class="flex min-h-11 items-center gap-1.5 rounded-md px-2 text-accent hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-accent"
          onclick={() => { if (primary) void pickPrimary(primary) }}
        >
          <RefreshCw size={14} strokeWidth={2.25} /> Retry
        </button>
      {/if}
    </div>
  {:else if secondaryKind}
    <div class="relative pl-2">
      <div class="flex items-center gap-2">
        {#if secondary}
          <img
            src={secondary.imageUrl}
            alt=""
            class="h-9 w-9 flex-shrink-0 rounded-md object-cover"
            onerror={hideBrokenImage}
          />
        {/if}
        <input
          type="text"
          bind:value={secondaryQuery}
          oninput={onSecondaryInput}
          aria-label={SECONDARY_PLACEHOLDERS[secondaryKind]}
          maxlength="120"
          autocomplete="off"
          placeholder={SECONDARY_PLACEHOLDERS[secondaryKind]}
          class="min-h-11 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/10 px-3 py-2 text-sm text-white placeholder:text-gray-500 focus:border-accent focus:outline-none"
        />
        {#if secondaryQuery}
          <button
            type="button"
            aria-label="Clear partner"
            class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-white/10 hover:text-white"
            onclick={clearSecondary}
          >
            <X size={16} strokeWidth={2.25} />
          </button>
        {/if}
      </div>

      {#if secondarySuggestions.length > 0}
        <ul class="absolute inset-x-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-lg border border-white/15 bg-surface shadow-xl">
          {#each secondarySuggestions as card (card.name)}
            <li>
              <button
                type="button"
                class="min-h-11 w-full px-3 py-2 text-left text-sm text-white hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none"
                onclick={() => pickSecondary(card)}
              >
                {card.name}
              </button>
            </li>
          {/each}
        </ul>
      {:else if secondaryStatus === 'empty'}
        <p class="search-status pl-2 text-white/45" role="status">
          <SearchX size={14} strokeWidth={2.25} /> No pairing suggestions found
        </p>
      {:else if secondaryStatus === 'offline' || secondaryStatus === 'error'}
        <p class="search-status pl-2 text-red-300" role="alert">
          <CircleAlert size={14} strokeWidth={2.25} />
          {secondaryStatus === 'offline' ? 'Offline. Art search needs a connection.' : 'Scryfall is unavailable. Try again.'}
        </p>
      {/if}
    </div>
  {/if}

  {#if showDisclosure}
    <p class="text-xs text-white/70">
      Search terms and browser request metadata go to Scryfall; art requests go to its image host.
      <a href="https://scryfall.com/docs/api" target="_blank" rel="noopener noreferrer" class="underline hover:text-white focus-visible:outline-2 focus-visible:outline-accent">API details</a>
    </p>
  {/if}
</div>

<style>
  .search-status {
    display: flex;
    min-height: 1.75rem;
    align-items: center;
    gap: 0.35rem;
    padding-top: 0.35rem;
    font-size: 0.75rem;
  }
</style>
