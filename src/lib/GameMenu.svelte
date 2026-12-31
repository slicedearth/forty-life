<script lang="ts">
  import { untrack } from 'svelte'
  import {
    ArrowLeft,
    Coins,
    Dices,
    Download,
    FilePlus2,
    FileUp,
    History,
    RotateCcw,
    SlidersHorizontal,
    Timer,
    UsersRound,
    UserRound,
  } from '@lucide/svelte'
  import Modal from './Modal.svelte'
  import TableSettings from './TableSettings.svelte'
  import type { Player } from './types'
  import type { TableOptions } from './layout'
  import type { SavedState } from './storage'
  import { parseStartingLife } from './numeric'
  import { signed } from './actions'

  const {
    players,
    history,
    table,
    turn,
    onTurn,
    onUndo,
    onGroup,
    onSettings,
    onExport,
    onRestore,
    onConfirm,
    onClose,
    exportError,
    announcement,
  }: {
    players: Player[]
    history: string[]
    table: TableOptions
    turn: SavedState['turn']
    onTurn: (turn: SavedState['turn']) => void
    onUndo: () => void
    onGroup: (ids: number[], delta: number) => void
    onSettings: (value: TableOptions) => void
    onExport: () => void
    onRestore: () => void
    onConfirm: (action: 'new' | 'reset') => void
    onClose: () => void
    exportError: string
    announcement: string
  } = $props()
  const tools = [
    { name: 'Group life', icon: UsersRound },
    { name: 'History', icon: History },
    { name: 'Randomiser', icon: Dices },
    { name: 'Turns', icon: Timer },
    { name: 'Table settings', icon: SlidersHorizontal },
    { name: 'Backups', icon: Download },
  ] as const
  let view = $state<string>('Game menu')
  const active = $derived(players.filter((p) => !p.out))
  let ids = $state<number[]>(untrack(() => active.map((p) => p.id)))
  let custom = $state('5')
  const amount = $derived(parseStartingLife(custom, 0).value)
  let random = $state('')
  let rolls = $state(0)
  const pick = (size: number) => Math.floor(Math.random() * size)
  const current = $derived(active.findIndex((p) => p.id === turn?.playerId))
  function result(value: string) {
    random = value
    rolls++
  }
</script>

<Modal title={view} {onClose}>
  <div class="stack">
    <span class="sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>
    {#if view === 'Game menu'}
      <div class="menu">
        {#each tools as tool}
          <button class="control" onclick={() => (view = tool.name)}>
            <tool.icon size={20} />{tool.name}
          </button>
        {/each}
      </div>
      <div class="flex gap-2 rule flex-wrap">
        <button
          class="control flex-1"
          onclick={(event) => {
            event.currentTarget.focus()
            onConfirm('reset')
          }}
        >
          <RotateCcw size={17} />Reset life
        </button>
        <button
          class="control flex-1"
          onclick={(event) => {
            event.currentTarget.focus()
            onConfirm('new')
          }}
        >
          <FilePlus2 size={17} />New game
        </button>
      </div>
    {:else}
      <button class="control self-start" onclick={() => (view = 'Game menu')}>
        <ArrowLeft size={16} />Game menu
      </button>
      {#if view === 'Group life'}
        <div class="menu">
          {#each active as player (player.id)}
            <label class="control">
              <input type="checkbox" bind:group={ids} value={player.id} />
              {player.name}
            </label>
          {:else}<p class="hint">No active players.</p>{/each}
        </div>
        <div class="segments">
          {#each [1, 5, 10, 20] as n}
            <button aria-pressed={amount === n} onclick={() => (custom = String(n))}>{n}</button>
          {/each}
        </div>
        <label>
          <span class="label">Amount per player</span>
          <input class="field" inputmode="numeric" bind:value={custom} />
        </label>
        {#if !amount}<p class="error">Enter a whole amount from 1 to 9999.</p>{/if}
        <div class="flex flex-wrap gap-2">
          {#each [-1, 1] as sign}
            <button
              class="primary flex-1"
              disabled={!amount || !ids.length}
              onclick={() => {
                if (amount) onGroup(ids, amount * sign)
                onClose()
              }}
            >
              {amount ? signed(amount * sign) : sign === 1 ? '+' : '-'} life
            </button>
          {/each}
        </div>
      {:else if view === 'History'}
        <button class="control" disabled={!history.length} onclick={onUndo}>Undo last change</button>
        <ol class="stack">
          {#each history.slice().reverse() as message}
            <li class="rule">{message}</li>
          {:else}<li class="hint">No counter changes this session.</li>{/each}
        </ol>
      {:else if view === 'Randomiser'}
        <div class="grid grid-cols-3 gap-2">
          {#each [4, 6, 8, 10, 12, 20] as sides}
            <button class="control" onclick={() => result('D' + sides + ': ' + (pick(sides) + 1))}>
              D{sides}
            </button>
          {/each}
        </div>
        <div class="menu">
          <button class="control" onclick={() => result(pick(2) ? 'Heads' : 'Tails')}>
            <Coins size={18} />Flip coin
          </button>
          <button
            class="control"
            disabled={!active.length}
            onclick={() => result(active[pick(active.length)].name)}
          >
            <UserRound size={18} />Random player
          </button>
        </div>
        <output class="display text-center text-3xl" aria-live="polite">
          {#if random}<span class="hint block">Result {rolls}</span>{random}{/if}
        </output>
      {:else if view === 'Turns'}
        {#if turn}
          <strong>Turn {turn.number} &middot; {active[current]?.name}</strong>
          <button
            class="primary"
            disabled={turn.number >= 9999}
            onclick={() => {
              if (turn)
                onTurn({ number: turn.number + 1, playerId: active[(current + 1) % active.length].id })
              onClose()
            }}
          >
            Next turn
          </button>
          <button class="control" onclick={() => onTurn(undefined)}>Stop tracking</button>
        {:else}
          <h3>First player</h3>
          {#each active as player}
            <button
              class="control"
              onclick={() => {
                onTurn({ number: 1, playerId: player.id })
                onClose()
              }}
            >
              {player.name}
            </button>
          {:else}<p class="hint">No active players.</p>{/each}
        {/if}
      {:else if view === 'Table settings'}
        <TableSettings {table} onChange={onSettings} />
      {:else if view === 'Backups'}
        <button class="control" onclick={onExport}><Download size={18} />Download game backup</button>
        {#if exportError}<p class="error" role="status">{exportError}</p>{/if}
        <button class="control" onclick={onRestore}><FileUp size={18} />Restore backup</button>
      {/if}
    {/if}
  </div>
</Modal>

<style>
  .menu {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
    gap: 0.5rem;
  }
  .menu button {
    flex-direction: column;
    padding-block: 1rem;
  }
  .menu :global(svg) {
    color: var(--color-accent);
  }
  input[type='checkbox'] {
    accent-color: var(--color-accent);
    width: 18px;
    height: 18px;
    flex: none;
  }
</style>
