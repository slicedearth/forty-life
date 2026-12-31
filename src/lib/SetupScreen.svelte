<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { innerWidth, innerHeight } from 'svelte/reactivity/window'
  import {
    Bookmark,
    Check,
    ChevronDown,
    Download,
    FileUp,
    Pencil,
    Play,
    RotateCcw,
    SlidersHorizontal,
    UsersRound,
    Heart,
    LayoutGrid,
  } from '@lucide/svelte'
  import { PLAYER_COLORS } from './types'
  import type { PlayerConfig } from './game'
  import type { SavedPod } from './storage'
  import type { Library } from './library.svelte'
  import { parseStartingLife } from './numeric'
  import { arrange, DEFAULT_TABLE, layouts, shiftSeat, type TableOptions } from './layout'
  import Crest from './Crest.svelte'
  import FullscreenButton from './FullscreenButton.svelte'
  import SeatArt from './SeatArt.svelte'
  import TableGrid from './TableGrid.svelte'
  import TableSettings from './TableSettings.svelte'
  import Modal from './Modal.svelte'
  import PlayerEditor from './PlayerEditor.svelte'
  import PodLibrary from './PodLibrary.svelte'

  const {
    lastPod,
    onStart,
    onExport,
    onRestore,
    library,
    defaults,
  }: {
    lastPod: SavedPod | null
    onStart: (pod: SavedPod) => void
    onExport: () => void
    onRestore: () => void
    library: Library
    defaults: TableOptions
  } = $props()

  const fresh = (): PlayerConfig[] =>
    [0, 5, 3, 6, 1, 4].map((color, index) => ({
      name: 'Player ' + (index + 1),
      color: PLAYER_COLORS[color],
      commanders: [],
    }))
  let configs = $state.raw(fresh())
  let count = $state(4)
  let preset = $state(40)
  let custom = $state('')
  let table = $state.raw(untrack(() => defaults))
  let selected = $state<number | null>(null)
  let panel = $state<'settings' | 'pods' | null>(null)
  let editor = $state<HTMLDivElement>()
  let input: HTMLInputElement
  let tried = $state(false)
  const result = $derived(parseStartingLife(custom, preset))
  const players = $derived(configs.slice(0, count))
  const names = $derived(players.map((p, i) => p.name.trim() || 'Player ' + (i + 1)))
  const plan = $derived(arrange(count, table.layout, (innerHeight.current ?? 0) > (innerWidth.current ?? 0)))
  const pod = $derived(
    result.value === null
      ? null
      : {
          players: players.map((player, i) => ({ ...player, name: names[i] })),
          startingLife: result.value,
          table,
        }
  )

  export function usePod(value: SavedPod) {
    count = value.players.length
    configs = [...value.players, ...fresh().slice(count)]
    preset = value.startingLife === 20 ? 20 : 40
    custom = value.startingLife === preset ? '' : String(value.startingLife)
    table = value.table ?? DEFAULT_TABLE
    tried = false
    selected = null
  }
  async function select(index: number) {
    selected = selected === index ? null : index
    await tick()
    const name = editor?.querySelector('input')
    name?.focus({ preventScroll: true })
    name?.select()
    editor?.scrollIntoView({ block: 'nearest' })
  }
  function start() {
    if (pod) onStart(pod)
    else {
      tried = true
      input.focus()
    }
  }
</script>

<div class="setup">
  <header>
    <div class="brand display"><Crest size={40} />Forty Life</div>
    <button class="tool" aria-label="Restore backup" title="Restore backup" onclick={onRestore}>
      <FileUp size={19} />
    </button>
    <button
      class="tool"
      aria-label="Table settings"
      title="Table settings"
      onclick={() => (panel = 'settings')}
    >
      <SlidersHorizontal size={19} />
    </button>
  </header>
  <div class="workspace">
    <div class="choices stack">
      <h1 class="display">Set up your game</h1>
      <div class="setup-row" role="group" aria-label="Players">
        <span class="label"><UsersRound size={17} />Players</span>
        <div class="segments">
          {#each [2, 3, 4, 5, 6] as n}
            <button
              aria-pressed={count === n}
              onclick={() => {
                count = n
                selected = null
              }}
            >
              {n}
            </button>
          {/each}
        </div>
      </div>
      <div class="setup-row" role="group" aria-label="Starting life">
        <span class="label"><Heart size={17} />Starting life</span>
        <div class="segments">
          {#each [20, 40] as value}
            <button
              aria-pressed={preset === value && !custom.trim()}
              onclick={() => {
                preset = value
                custom = ''
                tried = false
              }}
            >
              {value}
            </button>
          {/each}
          <input
            bind:this={input}
            class="field"
            aria-label="Custom starting life"
            placeholder="Custom"
            aria-invalid={tried && !!result.error}
            aria-describedby={tried && result.error ? 'life-error' : undefined}
            inputmode="numeric"
            bind:value={custom}
            oninput={() => (tried = false)}
          />
        </div>
        {#if tried && result.error}<p id="life-error" class="error mt-1" role="alert">{result.error}</p>{/if}
      </div>
      <div class="setup-row" role="group" aria-label="Seating">
        <span class="label"><LayoutGrid size={17} />Seating</span>
        <div class="segments">
          {#each layouts as layout}
            <button
              class="capitalize"
              aria-pressed={table.layout === layout}
              onclick={() => (table = { ...table, layout })}
            >
              {layout}
            </button>
          {/each}
        </div>
      </div>
    </div>
    <section>
      <div class="flex items-center justify-between mb-3 gap-2">
        <h2 class="display">Table preview</h2>
        <button class="control" onclick={() => (panel = 'pods')}><Bookmark size={16} />Saved pods</button>
      </div>
      <div class="preview">
        <TableGrid {plan} rotations={players.map((p) => p.rotation ?? 0)} preview>
          {#snippet children(i, angle)}
            {const p = $derived(players[i])}
            <button
              class="tile"
              aria-expanded={selected === i}
              aria-label="Edit {names[i]}, seat {i + 1}"
              title="Edit {names[i]}"
              onclick={() => select(i)}
              style:--color={p.color}
            >
              <SeatArt
                color={p.color}
                theme={table.theme}
                images={p.commanders.map((c) => c.imageUrl)}
                focus={p.focus}
                shade={p.shade}
              />
              <span
                class={['pencil', {
                  inward: plan.seats[i].x + plan.seats[i].w === 0.5 && plan.seats[i].y === 0.5,
                }]}
              >
                <Pencil size={14} />
              </span>
              <span class="name">{names[i]}</span>
              <strong class={{ large: custom.length > 2 }}>{result.value ?? '?'}</strong>
              <span class="direction" style:transform={'rotate(' + angle + 'deg)'}>
                <ChevronDown size={18} />
              </span>
            </button>
          {/snippet}
          {#snippet tools()}<span class="seal"><Crest size={36} /></span>{/snippet}
        </TableGrid>
      </div>
      {#if selected !== null}
        {const i = $derived(selected)}
        {#key i}
          <div class="editor stack" bind:this={editor}>
            <div class="flex items-center justify-between gap-2">
              <h2 class="display">Seat {i + 1}</h2>
              <button class="control" onclick={() => (selected = null)}><Check size={16} />Done</button>
            </div>
            <PlayerEditor
              setup
              config={configs[i]}
              index={i}
              {library}
              {names}
              onChange={(value) => (configs = configs.map((p, n) => (n === i ? value : p)))}
              onSwap={(target) => {
                configs = shiftSeat(configs, i, target)
                selected = target
              }}
            />
          </div>
        {/key}
      {/if}
    </section>
    <div class="actions">
      {#if lastPod}
        <div class="flex gap-2">
          <button class="control flex-1" onclick={() => lastPod && usePod(lastPod)}>
            <RotateCcw size={16} />Reuse pod
          </button>
          <button
            class="tool"
            aria-label="Download pod backup"
            title="Download pod backup"
            onclick={onExport}
          >
            <Download size={17} />
          </button>
        </div>
      {/if}
      <div class="flex items-center gap-2">
        <button class="primary flex-1" onclick={start}><Play size={18} fill="currentColor" />Start game</button>
        <FullscreenButton />
      </div>
    </div>
  </div>
</div>

{#if panel === 'settings'}
  <Modal title="Table settings" onClose={() => (panel = null)}>
    <TableSettings {table} seating={false} onChange={(value) => (table = value)} />
  </Modal>
{:else if panel === 'pods'}
  <PodLibrary {library} {pod} onUse={usePod} onClose={() => (panel = null)} />
{/if}

<style>
  .setup {
    overflow: auto;
    min-height: 0;
    padding: 0 4%;
    flex: 1;
    scroll-padding-bottom: 8rem;
  }
  header,
  .workspace {
    max-width: 66rem;
    margin: auto;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 1.4rem 0;
    border-bottom: 1px solid var(--line);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    margin-right: auto;
    font-size: 1.85rem;
  }
  .workspace {
    display: grid;
    grid-template-columns: minmax(290px, 1fr) minmax(0, 1.75fr);
    gap: 1.8rem 7%;
    padding: clamp(2rem, 8dvh, 6rem) 0;
    grid-template-rows: auto 1fr;
  }
  .choices {
    gap: 1.55rem;
  }
  h1 {
    font-size: 2.25rem;
    line-height: 1.2;
  }
  h2 {
    font-size: 1.5rem;
  }
  .label {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  .label :global(svg) {
    color: var(--color-accent);
  }
  .segments input {
    width: 36%;
    text-align: center;
    padding-inline: 0.25rem;
    border-radius: 5px;
  }
  .segments input:not(:placeholder-shown) {
    color: var(--color-accent);
    border-color: #f4cd8799;
  }
  .segments button:not(.capitalize) {
    font-size: 1.0625rem;
  }
  section {
    grid-area: 1/2/3/3;
    min-width: 0;
  }
  .preview {
    position: relative;
    height: clamp(26rem, 53dvh, 34rem);
    border-radius: 8px;
    overflow: hidden;
  }
  .tile {
    width: 100%;
    height: 100%;
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    color: white;
    container-type: size;
    overflow: hidden;
  }
  .tile::after {
    content: '';
    position: absolute;
    inset: 0;
    border: 2px solid color-mix(in srgb, var(--color), white 30%);
    opacity: 0.65;
  }
  .tile:hover::after,
  .tile:focus-visible::after,
  .tile[aria-expanded='true']::after {
    border: 3px solid var(--color-accent);
    opacity: 1;
  }
  .tile span,
  .tile strong {
    position: relative;
    text-shadow: 0 2px 8px #0007;
  }
  .name {
    font-size: 0.95rem;
    font-weight: 600;
    max-width: 80%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  strong {
    line-height: 1;
    font-family: var(--display);
    font-size: 4rem;
    font-weight: normal;
    font-variant-numeric: tabular-nums;
  }
  strong.large {
    font-size: 2.625rem;
  }
  .tile .pencil {
    position: absolute;
    top: 10px;
    right: 10px;
    background: #0004;
    padding: 7px;
    border-radius: 50%;
  }
  .tile .pencil.inward {
    right: auto;
    left: 8px;
  }
  .tile .direction {
    position: absolute;
    bottom: 6px;
    opacity: 0.8;
  }
  .seal {
    display: grid;
    place-items: center;
    width: 56px;
    height: 56px;
    background: var(--color-bg);
    border: 1px solid #ffffff50;
    border-radius: 50%;
  }
  .actions {
    display: grid;
    gap: 0.65rem;
    align-self: start;
  }
  .actions .primary {
    min-height: 3.25rem;
    font-size: 1.0625rem;
  }
  .editor {
    margin: 1.5rem 0;
    scroll-margin: 1rem;
  }
  @container (max-width:196px) or (max-height:144px) {
    .tile .name {
      font-size: 0.8125rem;
    }
    .tile strong {
      font-size: 2.4rem;
    }
    .tile strong.large {
      font-size: 1.75rem;
    }
    .tile .pencil {
      top: 4px;
      right: 4px;
      padding: 3px;
    }
    .tile .direction {
      bottom: 1px;
    }
  }
  @container (max-width:115px) or (max-height:108px) {
    .tile .pencil {
      display: none;
    }
    .tile .name {
      font-size: 0.75rem;
    }
    .tile strong {
      font-size: 1.625rem;
    }
    .tile strong.large {
      font-size: 1.25rem;
    }
  }
  @media (max-width: 760px) {
    header {
      padding: 0.7rem 0;
    }
    .brand {
      font-size: 1.55rem;
      gap: 0.45rem;
    }
    .workspace {
      display: flex;
      flex-direction: column;
      gap: 1rem;
      padding: 1.1rem 0 0;
    }
    .choices {
      gap: 0.9rem;
    }
    h1 {
      font-size: 1.75rem;
    }
    h2 {
      font-size: 1.25rem;
    }
    .label {
      margin-bottom: 0.3rem;
    }
    .preview {
      height: clamp(15rem, calc(100dvh - 35.5rem), 26rem);
    }
    .seal {
      width: 40px;
      height: 40px;
    }
    .seal :global(img) {
      width: 28px;
    }
    .actions {
      width: 100%;
      padding: 0.3rem 0 0.7rem;
      background: var(--color-bg);
    }
    .workspace:has(.editor) .actions {
      position: sticky;
      bottom: 0;
      z-index: 6;
    }
    .actions .primary {
      min-height: 48px;
    }
  }
  @media (max-width: 760px) and (max-height: 790px) {
    .workspace {
      padding-top: 1rem;
      gap: 0.7rem;
    }
    .choices {
      gap: 0.6rem;
    }
    .choices .setup-row {
      min-width: 0;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0;
    }
    .choices .segments {
      flex: 1;
    }
    .choices .error {
      width: 100%;
    }
    .choices .label {
      width: 5rem;
      min-height: 54px;
      font-size: 0.8125rem;
      margin: 0;
    }
    .label :global(svg) {
      display: none;
    }
    .choices .segments {
      gap: 1px;
    }
    .segments button.capitalize {
      font-size: 0.75rem;
    }
    .segments input {
      font-size: 0.9375rem;
    }
    .preview {
      height: clamp(12rem, calc(100dvh - 28rem), 20rem);
    }
    .tile .direction {
      bottom: 0;
    }
  }
  @media (max-width: 760px) and (max-height: 670px) {
    header {
      padding: 0.35rem 0;
    }
    .workspace {
      padding-top: 0.6rem;
      gap: 0.4rem;
    }
    .choices {
      gap: 0.375rem;
    }
    .choices h1 {
      position: absolute;
      width: 1px;
      height: 1px;
      clip-path: inset(50%);
      overflow: hidden;
    }
    .preview {
      height: clamp(10rem, calc(100dvh - 24.75rem), 18rem);
    }
    .actions {
      padding: 0.4rem 0;
    }
  }
  @media (max-height: 500px) {
    .workspace:has(.editor) .actions {
      position: static;
    }
  }
</style>
