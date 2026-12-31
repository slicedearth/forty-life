<script lang="ts">
  import { LayoutGrid, Moon, Sun, Undo2 } from '@lucide/svelte'
  import TableGrid from './TableGrid.svelte'
  import PlayerCounter from './PlayerCounter.svelte'
  import FullscreenButton from './FullscreenButton.svelte'
  import type { arrange } from './layout'
  import type { SavedState } from './storage'

  const {
    players,
    table,
    turn,
    dayNight,
    initiativeId,
    monarchId,
    plan,
    interactionKey,
    disabled,
    canUndo,
    onLife,
    onDetails,
    onDamage,
    onMenuDamage,
    onUndo,
    onMenu,
    onDayNight,
  }: Pick<SavedState, 'players' | 'dayNight' | 'turn' | 'initiativeId' | 'monarchId'> & {
    plan: ReturnType<typeof arrange>
    table: NonNullable<SavedState['table']>
    interactionKey: string
    disabled: boolean
    canUndo: boolean
    onLife: (playerId: number, delta: number) => void
    onDetails: (id: number) => void
    onDamage: (playerId: number, commanderId: string, delta: number) => void
    onMenuDamage: (id: number) => void
    onUndo: () => void
    onMenu: () => void
    onDayNight: () => void
  } = $props()
  const rotations = $derived(players.map((p) => p.rotation ?? 0))
</script>

<TableGrid {plan} {rotations}>
  {#snippet children(i, angle)}
    {const player = $derived(players[i])}
    <PlayerCounter
      {player}
      opponents={players}
      theme={table.theme}
      turn={turn?.playerId === player.id ? turn.number : undefined}
      interactionKey={interactionKey + ':' + angle}
      {disabled}
      isMonarch={monarchId === player.id}
      isInitiative={initiativeId === player.id}
      onChange={(delta) => onLife(player.id, delta)}
      onOpenDetail={() => onDetails(player.id)}
      onQuickDamage={(commanderId, delta) => onDamage(player.id, commanderId, delta)}
      onOpenDamageMenu={() => onMenuDamage(player.id)}
    />
  {/snippet}
  {#snippet tools()}
    <div class="game-tools" role="toolbar" aria-label="Game controls">
      <button
        aria-label="Undo"
        title="Undo"
        class="game-tool"
        onclick={onUndo}
        disabled={!canUndo || disabled}
      >
        <Undo2 size={19} />
      </button>
      <button
        aria-label="Game menu"
        title="Game menu"
        class="game-tool highlight"
        {disabled}
        onclick={(event) => {
          event.currentTarget.focus()
          onMenu()
        }}
      >
        <LayoutGrid size={20} />
      </button>
      <button
        aria-label={dayNight === 'day' ? 'Switch to night' : 'Switch to day'}
        title={dayNight === 'day' ? 'Day' : 'Night'}
        aria-pressed={dayNight === 'night'}
        class="game-tool"
        {disabled}
        onclick={onDayNight}
      >
        {#if dayNight === 'day'}<Sun size={19} />{:else}<Moon size={19} />{/if}
      </button>
      <FullscreenButton toolbar />
    </div>
  {/snippet}
</TableGrid>
<div
  class="pointer-events-none absolute inset-0 transition-colors duration-700"
  style:background-color={dayNight === 'night' ? 'rgba(17, 20, 61, 0.38)' : 'transparent'}
></div>

<style>
  .game-tools {
    display: flex;
    flex-direction: var(--tools-direction, row);
    gap: var(--tools-gap, 12px);
  }

  .game-tools :global(.game-tool) {
    display: flex;
    height: 44px;
    width: 44px;
    align-items: center;
    justify-content: center;
    border-radius: 9999px;
    color: rgb(255 255 255 / 0.72);
    transition:
      background-color 150ms,
      color 150ms,
      opacity 150ms;
  }

  .game-tools .highlight {
    color: var(--color-accent);
  }
  .game-tools :global(.game-tool:hover),
  .game-tools :global(.game-tool:focus-visible) {
    background: rgb(255 255 255 / 0.12);
    color: white;
    outline: none;
  }

  .game-tool:disabled {
    opacity: 0.28;
  }
</style>
