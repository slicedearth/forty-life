<script lang="ts">
  import { themes, layouts, type TableOptions } from './layout'
  const {
    table,
    onChange,
    seating = true,
  }: {
    table: TableOptions
    onChange: (table: TableOptions) => void
    seating?: boolean
  } = $props()
</script>

<div class="stack">
  {#if seating}
    <fieldset>
      <legend class="label">Seating</legend>
      <div class="segments">
        {#each layouts as layout}
          <button
            class="capitalize"
            aria-pressed={table.layout === layout}
            onclick={() => onChange({ ...table, layout })}
          >
            {layout}
          </button>
        {/each}
      </div>
    </fieldset>
  {/if}
  <fieldset>
    <legend class="label">Table style</legend>
    <div class="segments">
      {#each themes as theme}
        <button
          class="capitalize"
          aria-pressed={table.theme === theme}
          onclick={() => onChange({ ...table, theme })}
        >
          {theme}
        </button>
      {/each}
    </div>
  </fieldset>
  <fieldset>
    <legend class="label">Haptics</legend>
    <div class="segments">
      {#each ['off', 'light', 'strong'] as haptics}
        <button
          class="capitalize"
          aria-pressed={table.haptics === haptics}
          onclick={() => onChange({ ...table, haptics: haptics as TableOptions['haptics'] })}
        >
          {haptics}
        </button>
      {/each}
    </div>
  </fieldset>
</div>
