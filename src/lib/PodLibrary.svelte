<script lang="ts">
  import { Trash2, Save } from '@lucide/svelte'
  import type { SavedPod } from './storage'
  import type { Library } from './library.svelte'
  import Modal from './Modal.svelte'
  import ConfirmDialog from './ConfirmDialog.svelte'

  const {
    library,
    pod,
    onUse,
    onClose,
  }: {
    library: Library
    pod: SavedPod | null
    onUse: (pod: SavedPod) => void
    onClose: () => void
  } = $props()
  let label = $state('')
  let removing = $state<number | null>(null)
  function save() {
    if (!pod || !label.trim()) return
    if (library.save({ ...library.items, pods: [...library.items.pods, { label: label.trim(), pod }] }))
      label = ''
  }
</script>

<Modal title="Saved pods" {onClose}>
  <div class="stack">
    <form
      class="flex gap-2 items-end"
      onsubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <label class="min-w-0 flex-1">
        <span class="label">Pod name</span>
        <input class="field" placeholder="Friday night" maxlength="40" bind:value={label} />
      </label>
      <button class="primary" disabled={!label.trim() || !pod}><Save size={16} />Save pod</button>
    </form>
    {#if !pod}<p class="error">Enter a valid starting life before saving.</p>{/if}
    <p class="error empty:hidden" role="status">{library.error}</p>
    {#each library.items.pods as entry, i}
      <div class="flex items-center gap-2 rule">
        <div class="min-w-0 flex-1">
          {entry.label}
          <p class="hint">{entry.pod.players.length} players &middot; {entry.pod.startingLife} life</p>
        </div>
        <button
          class="control"
          aria-label="Use {entry.label}"
          onclick={() => {
            onUse(entry.pod)
            onClose()
          }}
        >
          Use
        </button>
        <button
          class="tool"
          aria-label="Delete {entry.label}"
          title="Delete pod"
          onclick={() => (removing = i)}
        >
          <Trash2 size={16} />
        </button>
      </div>
    {:else}
      <p class="hint">No saved pods on this device.</p>
    {/each}
  </div>
  {#if removing !== null}
    <ConfirmDialog
      title="Delete pod?"
      message="Remove {library.items.pods[removing].label} from saved pods on this device."
      confirmLabel="Delete pod"
      destructive
      onCancel={() => (removing = null)}
      onConfirm={() => {
        library.save({ ...library.items, pods: library.items.pods.filter((_, i) => i !== removing) })
        removing = null
      }}
    />
  {/if}
</Modal>
