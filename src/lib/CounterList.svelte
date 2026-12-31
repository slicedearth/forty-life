<script lang="ts">
  import { Plus, Minus, Trash2 } from '@lucide/svelte'
  import { MAX_TRACKS } from './storage'
  import type { Player } from './types'
  const {
    player,
    onTrack,
    onToggle,
  }: {
    player: Player
    onTrack: (name: string, delta: number) => void
    onToggle: (name: string) => void
  } = $props()
  let name = $state('')
  const counters = $derived(player.counters ?? [])
  const exists = (value: string) => counters.some((c) => c.name.toLowerCase() === value.toLowerCase())
</script>

<section class="stack rule">
  <h3 class="text-sm text-gray-400">Additional counters</h3>
  {#each counters as counter (counter.name)}
    <div class="flex flex-wrap items-center gap-1">
      <span class="min-w-12 flex-1">{counter.name}</span>
      <button
        class="tool"
        title="Decrease"
        aria-label="Decrease {counter.name} for {player.name}"
        disabled={!counter.value}
        onclick={() => onTrack(counter.name, -1)}
      >
        <Minus size={16} />
      </button>
      <strong class="text-center w-12 tabular-nums">{counter.value}</strong>
      <button
        class="tool"
        title="Increase"
        aria-label="Increase {counter.name} for {player.name}"
        disabled={counter.value >= 9999}
        onclick={() => onTrack(counter.name, 1)}
      >
        <Plus size={16} />
      </button>
      <button
        class="tool"
        title="Remove empty counter"
        aria-label="Remove {counter.name}"
        disabled={!!counter.value}
        onclick={() => onToggle(counter.name)}
      >
        <Trash2 size={16} />
      </button>
    </div>
  {/each}
  {#if counters.length < MAX_TRACKS}
    <div class="flex flex-wrap gap-2">
      {#each ['Energy', 'Storm', 'Mana', 'Experience'] as preset}
        {#if !exists(preset)}
          <button class="control" onclick={() => onToggle(preset)}><Plus size={14} />{preset}</button>
        {/if}
      {/each}
    </div>
    <form
      class="flex gap-2"
      onsubmit={(event) => {
        event.preventDefault()
        if (!name.trim() || exists(name.trim())) return
        onToggle(name.trim())
        name = ''
      }}
    >
      <input
        class="field"
        aria-label="Counter name"
        maxlength="24"
        placeholder="Counter name"
        bind:value={name}
      />
      <button
        class="tool"
        title="Add counter"
        aria-label="Add counter"
        disabled={!name.trim() || exists(name.trim())}
      >
        <Plus size={18} />
      </button>
    </form>
  {/if}
</section>
