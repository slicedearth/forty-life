<script lang="ts">
  import { onMount } from 'svelte'
  import { Maximize, Minimize } from '@lucide/svelte'
  import { canEnterFullscreen, enterFullscreen } from './platform'

  const { toolbar = false }: { toolbar?: boolean } = $props()
  let supported = $state(false)
  let active = $state(false)
  let pending = $state(false)
  let error = $state('')
  let disposed = false
  let clearError: ReturnType<typeof setTimeout> | undefined
  const label = $derived(active ? 'Exit full screen' : 'Enter full screen')

  onMount(() => {
    function sync() {
      active = Boolean(document.fullscreenElement)
      supported = active || canEnterFullscreen()
      error = ''
    }
    sync()
    document.addEventListener('fullscreenchange', sync)
    return () => {
      disposed = true
      clearTimeout(clearError)
      document.removeEventListener('fullscreenchange', sync)
    }
  })

  async function toggle() {
    if (pending) return
    pending = true
    error = ''
    clearTimeout(clearError)
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await enterFullscreen()
    } catch {
      if (disposed) return
      error = 'Full screen unavailable in this browser.'
      clearError = setTimeout(() => (error = ''), 3500)
    } finally {
      if (!disposed) pending = false
    }
  }
</script>

{#if supported}
  <button
    type="button"
    class={toolbar ? 'game-tool' : 'tool'}
    aria-label={label}
    title={label}
    aria-disabled={pending}
    onclick={toggle}
  >
    {#if active}<Minimize size={19} />{:else}<Maximize size={19} />{/if}
  </button>
  {#if error}
    <span class="notice" role="status">{error}</span>
  {/if}
{/if}

<style>
  .notice {
    position: fixed;
    inset: auto 1rem calc(env(safe-area-inset-bottom) + 0.75rem);
    margin-inline: auto;
    max-width: 21rem;
    background: #171819;
    padding: 0.65rem;
    text-align: center;
    font-size: 0.875rem;
    border-radius: 6px;
    pointer-events: none;
    z-index: 10;
  }
</style>
