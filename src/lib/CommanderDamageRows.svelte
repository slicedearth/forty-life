<script lang="ts">
  import { MAX_TRACKED_VALUE } from './numeric'
  import { Minus, Plus } from '@lucide/svelte'
  import type { Player } from './types'

  interface Props {
    player: Player
    opponents: Player[]
    onQuickDamage: (commanderId: string, delta: number) => void
    onResolveLegacy: (ownerId: number, allocations: Record<string, number>) => void
  }

  const { player, opponents, onQuickDamage, onResolveLegacy }: Props = $props()
  const commanders = $derived(opponents.flatMap(owner => owner.commanders.map((commander, index) => ({
    commander,
    owner,
    label: `${commander.art?.name ?? 'Commander'} - ${owner.name}, slot ${index + 1}`,
  }))))
  const legacy = $derived(Object.entries(player.legacyCommanderDamage))
  let allocations = $state<Record<string, number>>({})

  function allocationTotal(ownerId: number): number {
    return commanders.filter(row => row.commander.ownerId === ownerId)
      .reduce((sum, row) => sum + (allocations[row.commander.id] ?? 0), 0)
  }

  function canAllocate(ownerId: number, total: number) {
    return allocationTotal(ownerId) === total && commanders.every(({ commander }) =>
      commander.ownerId !== ownerId ||
      (player.commanderDamage[commander.id] ?? 0) + (allocations[commander.id] ?? 0) <= MAX_TRACKED_VALUE)
  }

  function setAllocation(commanderId: string, event: Event) {
    const value = (event.currentTarget as HTMLInputElement).valueAsNumber
    allocations[commanderId] = Number.isSafeInteger(value) && value >= 0 ? value : Number.NaN
  }

  function resolveLegacy(ownerId: number, total: number) {
    const owned = commanders.filter(row => row.commander.ownerId === ownerId)
    if (!owned.length || allocationTotal(ownerId) !== total) return
    onResolveLegacy(ownerId, Object.fromEntries(owned.map(row => [row.commander.id, allocations[row.commander.id] ?? 0])))
  }
</script>

<div class="flex flex-col gap-2">
    {#each commanders as { commander, owner, label } (commander.id)}
      {const damage = $derived(player.commanderDamage[commander.id] ?? 0)}
      <div class="damage-row" data-commander-id={commander.id}>
        <span
          class="h-9 w-9 flex-shrink-0 rounded-full border border-white/30 bg-cover bg-center"
          style:background-color={owner.color}
          style:background-image={commander.art?.imageUrl ? `url('${commander.art.imageUrl}')` : undefined}
          aria-hidden="true"
        ></span>
        <span class="min-w-0 break-words text-sm font-medium text-white">{label}</span>
        <button
          type="button"
          aria-label="Remove one commander damage from {label} to {player.name}"
          class="damage-step"
          onclick={() => onQuickDamage(commander.id, -1)}
          disabled={damage === 0}
        ><Minus size={15} strokeWidth={2.5} /></button>
        <span class="text-center text-lg font-bold tabular-nums {damage >= 21 ? 'text-red-300' : 'text-white'}">{damage}</span>
        <button
          type="button"
          aria-label="Add one commander damage from {label} to {player.name}"
          class="damage-step"
          onclick={() => onQuickDamage(commander.id, 1)}
        ><Plus size={15} strokeWidth={2.5} /></button>
      </div>
    {/each}

    {#each legacy as [ownerKey, total] (ownerKey)}
      {const ownerId = $derived(Number(ownerKey))}
      {const owner = $derived(opponents.find(candidate => candidate.id === ownerId))}
      {const owned = $derived(commanders.filter(row => row.commander.ownerId === ownerId))}
      <section class="border-t border-white/15 pt-3" data-legacy-owner-id={ownerKey}>
        <p class="text-sm text-amber-200">{owner?.name ?? `Player ${ownerId + 1}`}: {total} unresolved aggregate commander damage</p>
        <p class="mt-1 text-xs text-white/70">Not counted as lethal commander damage. Resolving clears Undo for these damage totals.</p>
        {#if owned.length > 0}
          <div class="mt-2 flex flex-col gap-2">
            {#each owned as row (row.commander.id)}
              <label class="flex items-center gap-3 text-sm">
                <span class="min-w-0 flex-1 break-words">{row.label}</span>
                <input type="number" min="0" max={total} step="1" value={allocations[row.commander.id] ?? 0}
                  aria-label="Allocate unresolved damage to {row.label}"
                  class="min-h-11 w-20 rounded-md border border-white/20 bg-black/20 px-2 text-white"
                  oninput={event => setAllocation(row.commander.id, event)} />
              </label>
            {/each}
            <p class="text-xs text-white/60" aria-live="polite">Allocated: {Number.isFinite(allocationTotal(ownerId)) ? allocationTotal(ownerId) : 'Invalid'} / {total}</p>
            <button type="button" class="resolve-button" disabled={!canAllocate(ownerId, total)}
              onclick={() => resolveLegacy(ownerId, total)}
            >Resolve legacy damage from {owner?.name ?? `Player ${ownerId + 1}`}</button>
          </div>
        {/if}
      </section>
    {/each}
  </div>

<style>
  .damage-row {
    display: grid;
    grid-template-columns: 2.25rem minmax(0, 1fr) 2.75rem minmax(2rem, max-content) 2.75rem;
    align-items: center;
    gap: 0.375rem;
    padding: 0.375rem 0;
  }

  @media (max-width: 26rem) {
    .damage-row {
      grid-template-columns: 2.75rem minmax(0, 1fr) 2.75rem;
    }
    .damage-row > span:nth-child(2) { grid-column: span 2; }
  }

  .damage-step {
    display: flex;
    height: 2.75rem;
    width: 2.75rem;
    align-items: center;
    justify-content: center;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-radius: 9999px;
    color: rgb(255 255 255 / 0.75);
    transition: background-color 150ms, border-color 150ms, color 150ms, opacity 150ms;
  }

  .resolve-button {
    min-height: 2.75rem;
    padding: 0.5rem;
    border: 1px solid rgb(255 255 255 / 0.2);
    border-radius: 0.5rem;
    font-size: 0.875rem;
  }

  button:hover,
  button:focus-visible {
    border-color: rgb(255 255 255 / 0.35);
    background: rgb(255 255 255 / 0.1);
    color: white;
  }

  button:disabled { opacity: 0.3; }
</style>
