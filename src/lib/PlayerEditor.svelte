<script lang="ts">
  import { Check, RotateCw, Save, Trash2 } from '@lucide/svelte'
  import { COLOR_NAMES, PLAYER_COLORS } from './types'
  import { MAX_PLAYER_NAME_LENGTH } from './security'
  import type { PlayerConfig } from './game'
  import type { Library } from './library.svelte'
  import CommanderPicker from './CommanderPicker.svelte'
  import ConfirmDialog from './ConfirmDialog.svelte'

  const {
    config,
    index,
    names,
    library,
    setup = false,
    onChange,
    onSwap,
  }: {
    config: PlayerConfig
    index: number
    names: string[]
    library: Library
    setup?: boolean
    onChange: (next: PlayerConfig) => void
    onSwap: (index: number) => void
  } = $props()
  let removing = $state<number | null>(null)
  let notice = $state('')
  const fallback = $derived('Player ' + (index + 1))
  function update(patch: Partial<PlayerConfig>) {
    notice = ''
    onChange({ ...config, ...patch })
  }
  function saveProfile() {
    const profile = { ...config, name: config.name.trim() || fallback }
    if (library.save({ ...library.items, profiles: [...library.items.profiles, profile] }))
      notice = 'Profile saved.'
  }
</script>

<div class="stack">
  <label>
    <span class="label">Name</span>
    <input
      class="field"
      aria-label="{fallback} name"
      maxlength={MAX_PLAYER_NAME_LENGTH}
      placeholder={fallback}
      value={config.name}
      oninput={(e) => update({ name: e.currentTarget.value })}
    />
  </label>
  <fieldset>
    <legend class="label">Colour</legend>
    <div class="swatches">
      {#each PLAYER_COLORS as color, i}
        <button
          aria-label="Choose {COLOR_NAMES[i]} for {fallback}"
          title={COLOR_NAMES[i]}
          aria-pressed={config.color === color}
          onclick={() => update({ color })}
        >
          <span style:background={color}>
            {#if config.color === color}<Check size={16} />{/if}
          </span>
        </button>
      {/each}
    </div>
  </fieldset>
  <div class="flex gap-2 items-end">
    <label class="flex-1 min-w-0">
      <span class="label">Swap seats</span>
      <select
        class="field"
        value=""
        onchange={(e) => {
          const target = Number(e.currentTarget.value)
          e.currentTarget.value = ''
          onSwap(target)
        }}
      >
        <option value="" disabled>Choose player</option>
        {#each names as name, i}
          {#if index !== i}<option value={i}>{i + 1}. {name}</option>{/if}
        {/each}
      </select>
    </label>
    <button
      title="Rotate seat"
      aria-label="Rotate seat"
      class="tool"
      onclick={() => update({ rotation: ((config.rotation ?? 0) + 90) % 360 })}
    >
      <RotateCw size={19} />
    </button>
  </div>
  <div class="rule">
    <h3 class="label">Commander art</h3>
    <CommanderPicker value={config.commanders} onChange={(commanders) => update({ commanders })} />
  </div>
  {#if config.commanders.length}
    <div class="grid grid-cols-2 gap-4">
      <label>
        Art position<input
          type="range"
          min="0"
          max="100"
          value={config.focus ?? 50}
          oninput={(e) => update({ focus: e.currentTarget.valueAsNumber })}
        />
      </label>
      <label>
        Dim art<input
          type="range"
          min="25"
          max="85"
          value={config.shade ?? 47}
          oninput={(e) => update({ shade: e.currentTarget.valueAsNumber })}
        />
      </label>
    </div>
  {/if}
  {#if setup && config.commanders.length < 2}
    <label class="flex gap-2 items-center min-h-11">
      <input
        type="checkbox"
        checked={!!config.secondSlot}
        onchange={(e) => update({ secondSlot: e.currentTarget.checked || undefined })}
      /> Second commander slot
    </label>
  {/if}
  <div class="rule stack">
    <button class="control" onclick={saveProfile}><Save size={17} />Save profile</button>
    <p role="status" class="hint empty:hidden">{library.error || notice}</p>
    {#if setup}
      {#each library.items.profiles as profile, i}
        <div class="flex gap-2">
          <button class="control flex-1" onclick={() => onChange(profile)}>Use {profile.name}</button>
          <button
            class="tool"
            aria-label="Delete profile {profile.name}"
            title="Delete profile"
            onclick={() => (removing = i)}
          >
            <Trash2 size={17} />
          </button>
        </div>
      {/each}
    {/if}
  </div>
</div>
{#if removing !== null}
  <ConfirmDialog
    title="Delete profile?"
    message="Remove {library.items.profiles[removing].name} from saved profiles on this device."
    confirmLabel="Delete profile"
    destructive
    onCancel={() => (removing = null)}
    onConfirm={() => {
      library.save({ ...library.items, profiles: library.items.profiles.filter((_, i) => i !== removing) })
      removing = null
    }}
  />
{/if}

<style>
  .swatches {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 2px;
  }
  .swatches button {
    min-height: 44px;
    display: grid;
    place-items: center;
  }
  .swatches span {
    display: grid;
    place-items: center;
    width: min(90%, 36px);
    aspect-ratio: 1;
    border: 1px solid #ffffff40;
    border-radius: 50%;
  }
  .swatches [aria-pressed='true'] span {
    outline: 2px solid white;
    outline-offset: 1px;
  }
  @media (max-width: 360px) {
    .swatches {
      grid-template-columns: repeat(4, 1fr);
    }
  }
</style>
