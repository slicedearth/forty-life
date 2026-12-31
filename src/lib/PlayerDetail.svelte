<script lang="ts">
  import { Crown, Download, KeyRound, Minus, Plus } from '@lucide/svelte'
  import type { CommanderCard, Player } from './types'
  import { parseStartingLife } from './numeric'
  import { preferences, type PlayerConfig } from './game'
  import type { Library } from './library.svelte'
  import PlayerEditor from './PlayerEditor.svelte'
  import CounterList from './CounterList.svelte'
  import CommanderDamageRows from './CommanderDamageRows.svelte'
  import Modal from './Modal.svelte'

  interface Props {
    player: Player
    opponents: Player[]
    angle: number
    library: Library
    onEdit: (config: PlayerConfig) => void
    onTrack: (name: string, delta: number) => void
    onToggle: (name: string) => void
    onToggleOut: () => void
    onSwap: (index: number) => void
    isMonarch: boolean
    isInitiative: boolean
    onClose: () => void
    onLifeChange: (delta: number) => void
    onPoisonChange: (delta: number) => void
    onCommanderDamageChange: (commanderId: string, delta: number) => void
    onCommanderTaxChange: (commanderId: string, delta: number) => void
    onAddCommander: () => void
    onControllerChange: (commanderId: string, controllerId: number) => void
    onResolveLegacy: (ownerId: number, allocations: Record<string, number>) => void
    exportError: string
    announcement: string
    onExport?: () => void
    onSetMonarch: () => void
    onSetInitiative: () => void
  }

  const {
    player,
    opponents,
    angle,
    library,
    onToggle,
    onTrack,
    onSwap,
    onToggleOut,
    isMonarch,
    isInitiative,
    onClose,
    onLifeChange,
    onPoisonChange,
    onCommanderDamageChange,
    onCommanderTaxChange,
    onEdit,
    onAddCommander,
    onControllerChange,
    onResolveLegacy,
    onExport,
    onSetMonarch,
    onSetInitiative,
    exportError,
    announcement,
  }: Props = $props()

  // A missing primary image must not turn the secondary into the primary.
  const art = $derived(
    player.commanders[0].art
      ? player.commanders
          .map((commander) => commander.art)
          .filter((card): card is CommanderCard => card !== null)
      : []
  )
  let tab = $state('Counters')
  let custom = $state('')
  const amount = $derived(parseStartingLife(custom, 0).value)
</script>

<Modal
  title="Player details"
  description="Life, poison, commander tax and damage for {player.name}."
  {angle}
  {onClose}
>
  <span class="sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>
  <div class="stack">
    <div class="flex items-center justify-between gap-2">
      <h3 class="font-semibold min-w-0">{player.name}</h3>
      <strong class="text-2xl tabular-nums">{player.life}</strong>
    </div>
    <div class="segments" role="group" aria-label="Player views">
      {#each ['Counters', 'Damage', 'Player'] as view}
        <button aria-pressed={tab === view} onclick={() => (tab = view)}>{view}</button>
      {/each}
    </div>
    {#if tab === 'Counters'}
      <section aria-label="Life">
        <div class="grid grid-cols-3 gap-2">
          {#each [-1, -5, -10, 1, 5, 10] as delta (delta)}
            <button
              type="button"
              class="life-btn"
              aria-label="{delta > 0 ? 'Increase' : 'Decrease'} life for {player.name} by {Math.abs(
                delta
              )} ({delta > 0 ? '+' : ''}{delta})"
              onclick={() => onLifeChange(delta)}
            >
              {delta > 0 ? '+' : ''}{delta}
            </button>
          {/each}
        </div>
        <div class="flex gap-2 mt-2">
          <button
            class="tool"
            title="Subtract amount"
            aria-label="Subtract custom life"
            disabled={!amount}
            onclick={() => amount && onLifeChange(-amount)}
          >
            <Minus size={18} />
          </button>
          <input
            class="field text-center"
            aria-label="Life amount"
            inputmode="numeric"
            placeholder="Other amount"
            bind:value={custom}
          />
          <button
            class="tool"
            title="Add amount"
            aria-label="Add custom life"
            disabled={!amount}
            onclick={() => amount && onLifeChange(amount)}
          >
            <Plus size={18} />
          </button>
        </div>
        {#if custom && !amount}<p class="error">Enter a whole amount from 1 to 9999.</p>{/if}
      </section>
      <section>
        <p class="mb-2 text-sm font-medium text-gray-400">Monarch &amp; Initiative</p>
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="life-btn {isMonarch ? '!border-amber-300 !bg-amber-500/20 !text-amber-300' : ''}"
            onclick={onSetMonarch}
          >
            <Crown size={16} strokeWidth={2.25} />
            {isMonarch ? 'Monarch' : 'Take monarch'}
          </button>
          <button
            type="button"
            class="life-btn {isInitiative ? '!border-violet-300 !bg-violet-500/20 !text-violet-300' : ''}"
            onclick={onSetInitiative}
          >
            <KeyRound size={16} strokeWidth={2.25} />
            {isInitiative ? 'Initiative' : 'Take initiative'}
          </button>
        </div>
      </section>
      <section class="border-t border-white/10 pt-4">
        <div class="mb-2 flex items-center justify-between">
          <p class="text-sm font-medium text-gray-400">Poison (10 is lethal)</p>
          <p class="text-2xl font-bold tabular-nums {player.poison >= 10 ? 'text-emerald-400' : ''}">
            {player.poison}
          </p>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="life-btn"
            aria-label="Decrease poison for {player.name} by one (-1)"
            onclick={() => onPoisonChange(-1)}
            disabled={player.poison === 0}
          >
            -1
          </button>
          <button
            type="button"
            class="life-btn"
            aria-label="Increase poison for {player.name} by one (+1)"
            onclick={() => onPoisonChange(1)}
          >
            +1
          </button>
        </div>
      </section>
      <section class="border-t border-white/10 pt-4">
        <p class="mb-2 text-sm font-medium text-gray-400">Commander tax</p>
        <div class="flex flex-col gap-3">
          {#each player.commanders as commander, index (commander.id)}
            {const label = $derived(`${commander.art?.name ?? 'Commander'} - ${player.name}, slot ${index + 1}`)}
            <div class="border-b border-white/10 pb-3" data-tax-commander-id={commander.id}>
              <div class="counter-row">
                <span
                  class="h-9 w-9 rounded-full border border-white/25 bg-cover bg-center"
                  style:background-color={player.color}
                  style:background-image={commander.art?.imageUrl
                    ? `url('${commander.art.imageUrl}')`
                    : undefined}
                  aria-hidden="true"
                ></span>
                <span class="min-w-0 break-words text-sm font-medium">{label}</span>
                <button
                  type="button"
                  class="life-btn step-btn"
                  aria-label="Reduce commander tax for {label} by two"
                  onclick={() => onCommanderTaxChange(commander.id, -2)}
                  disabled={commander.tax === 0}
                >
                  -2
                </button>
                <span class="text-center text-lg font-bold text-cyan-200 tabular-nums">+{commander.tax}</span>
                <button
                  type="button"
                  class="life-btn step-btn"
                  aria-label="Increase commander tax for {label} by two"
                  onclick={() => onCommanderTaxChange(commander.id, 2)}
                >
                  +2
                </button>
              </div>
              <label
                class="mt-2 grid min-w-0 grid-cols-1 items-center gap-2 text-sm text-gray-400 sm:grid-cols-[auto_minmax(0,1fr)]"
              >
                <span>Controller</span>
                <select
                  value={commander.controllerId}
                  aria-label="Controller for {label}"
                  class="min-h-11 w-full min-w-0 max-w-full truncate rounded-md border border-white/20 bg-surface px-2 text-white"
                  onchange={(event) => onControllerChange(commander.id, Number(event.currentTarget.value))}
                >
                  {#each opponents as controller (controller.id)}
                    <option value={controller.id}>{controller.name}</option>
                  {/each}
                </select>
              </label>
            </div>
          {/each}
        </div>
        {#if player.commanders.length < 2}
          <button type="button" class="life-btn mt-3 w-full px-2" onclick={onAddCommander}>
            <Plus size={16} /> Add secondary commander slot
          </button>
        {/if}
      </section>
      <CounterList {player} {onTrack} {onToggle} />
    {:else if tab === 'Damage'}
      <section class="border-t border-white/10 pt-4">
        <p class="mb-2 text-sm font-medium text-gray-400">
          Commander damage taken (21 from one commander is lethal)
        </p>
        <CommanderDamageRows {player} {opponents} onQuickDamage={onCommanderDamageChange} {onResolveLegacy} />
      </section>
    {:else}
      <PlayerEditor
        {library}
        index={opponents.findIndex((p) => p.id === player.id)}
        names={opponents.map((p) => p.name)}
        {onSwap}
        onChange={onEdit}
        config={{
          ...preferences(player),
          name: player.name,
          color: player.color,
          commanders: art,
          ...(player.commanders.length === 2 && { secondSlot: true }),
          ...(player.counters?.length && { tracks: player.counters.map((counter) => counter.name) }),
        }}
      />
      <button class="control" onclick={onToggleOut}>
        {player.out ? 'Reinstate player' : 'Mark eliminated'}
      </button>
      {#if onExport}
        <section class="border-t border-white/10 pt-4">
          <button type="button" class="life-btn w-full px-2 text-sm" onclick={onExport}>
            <Download size={16} /> Download game backup
          </button>
          {#if exportError}<p role="status" class="text-sm text-amber-200">{exportError}</p>{/if}
        </section>
      {/if}
    {/if}
  </div>
</Modal>

<style>
  .counter-row {
    display: grid;
    grid-template-columns: 2.25rem minmax(0, 1fr) 2.75rem minmax(2rem, max-content) 2.75rem;
    align-items: center;
    gap: 0.375rem;
  }
  @media (max-width: 26rem) {
    .counter-row {
      grid-template-columns: 2.75rem minmax(0, 1fr) 2.75rem;
    }
    .counter-row > span:nth-child(2) {
      grid-column: span 2;
    }
  }
  .life-btn {
    min-width: 0;
    overflow-wrap: anywhere;
    display: flex;
    min-height: 2.75rem;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    border-radius: 0.5rem;
    border: 1px solid rgba(255, 255, 255, 0.15);
    padding: 0.5rem 0;
    font-weight: 600;
    transition: border-color 0.15s;
  }
  .step-btn {
    height: 2.75rem;
    width: 2.75rem;
    padding: 0;
  }
  .life-btn:hover {
    border-color: rgba(255, 255, 255, 0.35);
  }
  .life-btn:active {
    background: rgba(255, 255, 255, 0.1);
  }
  .life-btn:disabled {
    opacity: 0.3;
  }
</style>
