<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { ReviewedBackup } from './backup'
  import { readBackup } from './platform'
  import Modal from './Modal.svelte'

  const {
    playing,
    onConfirm,
    onClose,
  }: {
    playing: boolean
    onConfirm: (backup: ReviewedBackup) => string | void
    onClose: () => void
  } = $props()
  let review = $state.raw<ReviewedBackup | null>(null)
  let error = $state('')
  let generation = 0
  onDestroy(() => {
    generation++
  })

  async function load(file?: File) {
    const id = ++generation
    review = null
    error = ''
    if (!file) return
    try {
      const parsed = await readBackup(file)
      if (id !== generation) return
      if (!parsed) error = 'Invalid or unsupported backup. Choose a Forty Life JSON file up to 256 KB.'
      else if (playing && parsed.kind === 'pod')
        error = 'Pod files open in setup only. Your game has not changed.'
      else review = parsed
    } catch {
      if (id === generation) error = 'Cannot read this file.'
    }
  }
</script>

<Modal title="Restore backup" {onClose}>
  <div class="stack">
    <label>
      <span class="label">Forty Life backup</span>
      <input
        class="field"
        type="file"
        accept=".json,application/json"
        onchange={(e) => load(e.currentTarget.files?.[0])}
      />
    </label>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if review}
      {const data = $derived(review.kind === 'game' ? review.state : review.pod)}
      <div class="rule">
        <h3 class="label">
          {review.kind === 'game' ? 'Game' : 'Pod'} &middot; {data.players.length} players &middot; {data.startingLife}
          starting life
        </h3>
        {#each data.players as player}
          <p>
            {player.name}
            {#if 'life' in player}
              &middot; {player.life} life{/if}
          </p>
        {/each}
      </div>
      {#if review.kind === 'game'}
        <p>Replace the current game and clear Undo history? Your saved pods and profiles stay unchanged.</p>
        {#if review.pod && !playing}
          <button
            class="control"
            onclick={() => {
              if (review?.pod) error = onConfirm({ kind: 'pod', pod: review.pod }) ?? ''
            }}
          >
            Use original setup instead
          </button>
        {/if}
      {:else}
        <p>Replace the current setup? No game starts until you choose Start game.</p>
      {/if}
    {/if}
    <div class="flex flex-wrap justify-end gap-2">
      <button class="control" onclick={onClose}>Cancel</button>
      {#if review}
        <button
          class="primary"
          onclick={() => {
            if (review) error = onConfirm(review) ?? ''
          }}
        >
          {review.kind === 'game' ? 'Restore game' : 'Replace setup'}
        </button>
      {/if}
    </div>
  </div>
</Modal>
