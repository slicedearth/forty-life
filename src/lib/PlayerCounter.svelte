<script lang="ts">
  import { Crown, KeyRound, Minus, MoreHorizontal, Plus, Skull, Swords } from '@lucide/svelte'
  import { onDestroy } from 'svelte'
  import SeatArt from './SeatArt.svelte'
  import type { Theme } from './layout'
  import { appliedValue, MIN_LIFE } from './numeric'
  import { signed } from './actions'
  import { isPlayerLethal } from './game'
  import { createPress } from './press'
  import { commanderLabel, type Player } from './types'

  interface Props {
    player: Player
    rotate?: boolean
    theme?: Theme
    turn?: number
    opponents: Player[]
    isMonarch: boolean
    isInitiative: boolean
    interactionKey: string
    disabled: boolean
    onChange: (delta: number) => void
    onOpenDetail: () => void
    onQuickDamage: (commanderId: string, delta: number) => void
    onOpenDamageMenu: () => void
  }

  const {
    player,
    rotate = false,
    theme = 'artwork',
    turn,
    opponents,
    isMonarch,
    isInitiative,
    interactionKey,
    disabled,
    onChange,
    onOpenDetail,
    onQuickDamage,
    onOpenDamageMenu,
  }: Props = $props()

  let flashDelta = $state<number | null>(null)
  let flashTimeout: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  let activeInteractionKey: string | undefined
  const canInteract = () =>
    !disposed &&
    !disabled &&
    !player.out &&
    activeInteractionKey === interactionKey &&
    typeof document !== 'undefined' &&
    document.visibilityState === 'visible'

  function bump(delta: number) {
    if (!canInteract()) return
    const applied = appliedValue(player.life, delta, MIN_LIFE) - player.life
    if (!applied) return
    onChange(delta)
    if (!canInteract()) return
    flashDelta = (flashDelta ?? 0) + applied
    clearTimeout(flashTimeout)
    flashTimeout = setTimeout(() => (flashDelta = null), 950)
  }

  const lifePress = createPress({ onStep: bump, isEnabled: canInteract })
  const pipPresses = new Map<string, ReturnType<typeof createPress>>()
  const commanderPips = $derived(
    opponents.flatMap((owner) =>
      owner.commanders.map((commander, index) => ({
        commander,
        color: owner.color,
        slot: owner.commanders.length > 1 ? index + 1 : null,
        label: `${owner.name}: ${commanderLabel(commander, index)}`,
      }))
    )
  )

  function pipPress(commanderId: string) {
    let press = pipPresses.get(commanderId)
    if (!press) {
      press = createPress({
        onStep: (delta) => onQuickDamage(commanderId, delta),
        isEnabled: () => canInteract() && commanderPips.some((pip) => pip.commander.id === commanderId),
      })
      pipPresses.set(commanderId, press)
    }
    return press
  }

  function clearFlash() {
    clearTimeout(flashTimeout)
    flashTimeout = undefined
    flashDelta = null
  }

  function cancelLife(event: PointerEvent) {
    if (lifePress.cancel(event)) clearFlash()
  }

  function moveLife(event: PointerEvent) {
    if (lifePress.move(event)) clearFlash()
  }

  function cancelInteractions() {
    lifePress.reset()
    for (const press of pipPresses.values()) press.reset()
    clearFlash()
  }

  // A life step replaces the player object, but does not end its press session.
  const session = $derived(`${interactionKey}:${player.id}:${rotate}:${disabled}`)
  $effect(() => {
    session
    const key = interactionKey
    cancelInteractions()
    activeInteractionKey = key
    return cancelInteractions
  })

  $effect(() => {
    const ids = new Set(commanderPips.map((pip) => pip.commander.id))
    for (const [id, press] of pipPresses) {
      if (!ids.has(id)) {
        press.destroy()
        pipPresses.delete(id)
      }
    }
  })

  onDestroy(() => {
    disposed = true
    lifePress.destroy()
    for (const press of pipPresses.values()) press.destroy()
    pipPresses.clear()
    clearTimeout(flashTimeout)
  })

  const worstCommanderDamage = $derived(Math.max(0, ...Object.values(player.commanderDamage)))
  const unresolved = $derived(Object.values(player.legacyCommanderDamage).some((amount) => amount > 0))
  const highestCommanderTax = $derived(Math.max(0, ...player.commanders.map((commander) => commander.tax)))
  const commanderArt = $derived(player.commanders.filter((commander) => commander.art !== null))
  const isLethal = $derived(isPlayerLethal(player))

  const lifeDigits = $derived(player.life.toString().length)
</script>

<svelte:window onblur={cancelInteractions} />
<svelte:document
  onvisibilitychange={() => {
    if (document.visibilityState !== 'visible') cancelInteractions()
  }}
/>

<div
  data-player-id={player.id}
  class={[
    'player-counter relative flex h-full w-full flex-row overflow-hidden border-4',
    {
      'is-lethal': isLethal,
      out: player.out,
      'active-turn': turn !== undefined,
      'compact-pips': commanderPips.length <= 4,
      'rotate-180': rotate,
    },
  ]}
  style:background={player.color}
  style:border-color={player.color}
  style:container-type="size"
>
  <SeatArt
    {theme}
    color={player.color}
    images={commanderArt.map((c) => c.art!.imageUrl)}
    focus={player.focus}
    shade={player.shade}
  />
  {#if player.out}<div class="absolute inset-0 bg-black/60 pointer-events-none"></div>{/if}

  <button
    type="button"
    disabled={disabled || player.out}
    aria-label="Decrease {player.name}'s life"
    class="relative flex flex-1 touch-pinch-zoom items-center justify-center active:bg-black/10"
    onpointerdown={(event) => lifePress.start(event, -1)}
    onpointerup={lifePress.end}
    onpointermove={moveLife}
    onpointerleave={cancelLife}
    onpointercancel={cancelLife}
    onlostpointercapture={cancelLife}
    onclick={(event) => lifePress.click(event, -1)}
  ></button>
  <button
    type="button"
    disabled={disabled || player.out}
    aria-label="Increase {player.name}'s life"
    class="relative flex flex-1 touch-pinch-zoom items-center justify-center active:bg-white/10"
    onpointerdown={(event) => lifePress.start(event, 1)}
    onpointerup={lifePress.end}
    onpointermove={moveLife}
    onpointerleave={cancelLife}
    onpointercancel={cancelLife}
    onlostpointercapture={cancelLife}
    onclick={(event) => lifePress.click(event, 1)}
  ></button>

  <button
    type="button"
    {disabled}
    aria-label="Open details for {player.name}{unresolved
      ? ', unresolved commander damage'
      : ''}{highestCommanderTax > 0 ? `, highest commander tax ${highestCommanderTax}` : ''}"
    class="icon-tool pointer-events-auto absolute right-2 bottom-2"
    onclick={(e) => {
      e.stopPropagation()
      e.currentTarget.focus({ preventScroll: true })
      cancelInteractions()
      onOpenDetail()
    }}
  >
    <MoreHorizontal size={17} strokeWidth={2.25} />
    {#if unresolved}
      <span
        class="absolute top-0 left-0 rounded-full bg-amber-300 px-1 text-xs font-bold text-black"
        title="Unresolved commander damage"
      >
        !
      </span>
    {/if}
    {#if highestCommanderTax > 0}
      <span
        class="tool-count absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-cyan-700 px-0.5 text-[9px] font-bold text-white shadow-sm"
        title="Highest commander tax"
      >
        +{highestCommanderTax}
      </span>
    {/if}
  </button>

  {#if commanderPips.length > 0}
    <div class="damage-pips absolute bottom-2 gap-1">
      {#each commanderPips as pip (pip.commander.id)}
        {const damage = $derived(player.commanderDamage[pip.commander.id] ?? 0)}
        {const thumbnail = $derived(pip.commander.art?.imageUrl)}
        <button
          type="button"
          disabled={disabled || player.out}
          aria-label="Deal commander damage from {pip.label}"
          title={pip.label}
          data-slot={pip.slot}
          style:--owner={pip.color}
          class={[
            'pip pointer-events-auto relative flex h-8 w-8 flex-shrink-0 touch-pinch-zoom items-center justify-center rounded-full border-2 border-white/80 bg-cover bg-center text-xs font-bold text-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)]',
            { recorded: damage > 0 },
          ]}
          style:background-color={pip.color}
          style:background-image={thumbnail ? `url('${thumbnail}')` : undefined}
          onpointerdown={(e) => {
            e.stopPropagation()
            pipPress(pip.commander.id).start(e, 1)
          }}
          onpointerup={(e) => {
            e.stopPropagation()
            pipPress(pip.commander.id).end(e)
          }}
          onpointermove={(event) => pipPress(pip.commander.id).move(event)}
          onpointerleave={(event) => pipPresses.get(pip.commander.id)?.cancel(event)}
          onpointercancel={(event) => pipPress(pip.commander.id).cancel(event)}
          onlostpointercapture={(event) => pipPresses.get(pip.commander.id)?.cancel(event)}
          onclick={(event) => {
            event.stopPropagation()
            pipPress(pip.commander.id).click(event, 1)
          }}
        >
          {#if damage > 0}
            <span
              class={[
                'flex h-full w-full items-center justify-center rounded-full bg-black/70',
                { 'small-total': damage > 999 },
              ]}
            >
              {damage}
            </span>
          {/if}
        </button>
      {/each}
    </div>

    <button
      type="button"
      disabled={disabled || player.out}
      aria-label="Assign commander damage"
      class="damage-menu-button icon-tool pointer-events-auto absolute bottom-2 left-2"
      onclick={(e) => {
        e.stopPropagation()
        e.currentTarget.focus({ preventScroll: true })
        cancelInteractions()
        onOpenDamageMenu()
      }}
    >
      <Swords size={16} strokeWidth={2.25} />
      {#if worstCommanderDamage > 0}
        <span
          class="tool-count absolute -top-1.5 -right-1.5 flex h-4 min-w-4 px-0.5 items-center justify-center rounded-full text-[10px] font-bold text-white {worstCommanderDamage >=
          21
            ? 'bg-red-600'
            : 'bg-orange-600'}"
        >
          {worstCommanderDamage}
        </span>
      {/if}
    </button>
  {/if}

  <div
    class="counter-readout pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-0.5 px-1"
  >
    <div data-player-meta class="player-meta-row">
      <span
        data-player-name
        class="player-name block h-5 min-w-0 max-w-[78%] shrink overflow-hidden px-1 text-xs leading-5 font-semibold text-ellipsis whitespace-nowrap text-white/70 uppercase sm:text-sm"
      >
        {player.out ? 'Out: ' : turn ? 'Turn ' + turn + ' · ' : ''}{player.name}
      </span>
      <div
        data-player-status
        class="status-row flex h-6 max-w-[calc(100%-0.5rem)] shrink-0 items-center gap-1 overflow-hidden text-[10px] font-semibold sm:text-xs"
      >
        {#if isMonarch}
          <span class="status-chip bg-amber-900/75 text-amber-200" title="Monarch">
            <Crown size={12} strokeWidth={2.25} />
          </span>
        {/if}
        {#if isInitiative}
          <span class="status-chip bg-violet-900/75 text-violet-200" title="Initiative">
            <KeyRound size={12} strokeWidth={2.25} />
          </span>
        {/if}
        {#if player.poison > 0}
          <span class="status-chip bg-emerald-900/75 text-emerald-200" title="Poison counters">
            <Skull size={11} strokeWidth={2.25} />
            {player.poison}
          </span>
        {/if}
        {#if worstCommanderDamage > 0}
          <span
            class="status-chip {worstCommanderDamage >= 21
              ? 'bg-red-900/80 text-red-300'
              : 'bg-orange-900/70 text-orange-300'}"
            title="Highest commander damage"
          >
            <Swords size={11} strokeWidth={2.25} />
            {worstCommanderDamage}
          </span>
        {/if}
      </div>
    </div>
    {#if flashDelta}
      <span class="change" aria-hidden="true">{signed(flashDelta)}</span>
    {/if}
    <div
      data-life-row
      class="life-row grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1"
    >
      <span class="flex justify-end drop-shadow-lg">
        <Minus size="1em" strokeWidth={2.5} />
      </span>
      <span
        data-life-total
        class={[
          'life-total min-w-0 text-center leading-none font-bold text-white drop-shadow-lg tabular-nums',
          {
            'life-increase': flashDelta !== null && flashDelta > 0,
            'life-decrease': flashDelta !== null && flashDelta < 0,
          },
        ]}
        data-digits={lifeDigits}
      >
        {player.life}
      </span>
      <span class="flex justify-start drop-shadow-lg">
        <Plus size="1em" strokeWidth={2.5} />
      </span>
    </div>
  </div>
</div>

<style>
  .player-counter {
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.08);
  }

  .player-counter.is-lethal {
    box-shadow:
      inset 0 0 0 3px rgb(248 113 113 / 0.9),
      inset 0 0 3rem rgb(127 29 29 / 0.42);
  }

  .player-meta-row {
    display: contents;
  }

  .player-name {
    order: 1;
  }

  .life-row {
    order: 2;
  }

  .status-row {
    order: 3;
  }

  .life-total {
    font-weight: 650;
    font-size: clamp(2rem, min(25cqw, 30cqh), 4.5rem);
    transition:
      color 120ms ease,
      transform 120ms ease,
      filter 120ms ease;
  }
  .life-total[data-digits='3'] {
    font-size: clamp(1.25rem, min(20cqw, 24cqh), 3.25rem);
  }
  .life-total[data-digits='4'] {
    font-size: clamp(0.875rem, min(16cqw, 22cqh), 3rem);
  }
  .life-total[data-digits='5'] {
    font-size: clamp(0.875rem, min(13cqw, 22cqh), 3rem);
  }

  .life-total.life-increase {
    color: rgb(134 239 172);
    filter: drop-shadow(0 0 0.6rem rgb(34 197 94 / 0.7));
    transform: scale(1.08);
  }

  .life-total.life-decrease {
    color: rgb(252 165 165);
    filter: drop-shadow(0 0 0.6rem rgb(239 68 68 / 0.7));
    transform: scale(1.08);
  }

  .icon-tool {
    display: flex;
    height: 2.75rem;
    width: 2.75rem;
    align-items: center;
    justify-content: center;
    border: 1px solid rgb(255 255 255 / 0.16);
    border-radius: 9999px;
    background: rgb(0 0 0 / 0.48);
    color: rgb(255 255 255 / 0.76);
    backdrop-filter: blur(8px);
    transition:
      border-color 150ms,
      background-color 150ms,
      color 150ms;
  }

  .icon-tool:hover,
  .icon-tool:focus-visible {
    border-color: rgb(255 255 255 / 0.35);
    background: rgb(0 0 0 / 0.64);
    color: white;
    outline: none;
  }

  .status-chip {
    display: inline-flex;
    height: 1.25rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.2rem;
    border-radius: 9999px;
    padding: 0 0.4rem;
  }

  .damage-pips {
    display: none;
  }

  .damage-menu-button {
    display: flex;
  }

  .pip[data-slot]::after {
    content: attr(data-slot);
    position: absolute;
    top: -6px;
    right: -4px;
    border-radius: 50%;
    background: #111;
    width: 14px;
    font-size: 10px;
    line-height: 14px;
  }

  .small-total {
    font-size: 10px;
  }

  .player-name {
    color: #fff;
    font-weight: 600;
    text-transform: none;
    font-size: 1rem;
    text-shadow: 0 1px 5px #000a;
  }
  .life-row {
    gap: min(5cqw, 2rem);
    text-shadow: 0 2px 6px #0008;
  }
  .life-row > span:not(.life-total) {
    color: #ffffffc9;
    font-size: clamp(1rem, min(11cqw, 16cqh), 2rem);
  }
  .counter-readout {
    padding: 12px 4px 57px;
  }
  .change {
    position: absolute;
    top: 6px;
    right: 6px;
    border-radius: 6px;
    background: #121212bd;
    color: white;
    font-weight: 700;
    padding: 1px 6px;
    font-size: 14px;
  }
  .player-counter.active-turn {
    border-color: var(--color-accent) !important;
  }
  .player-counter.is-lethal::after {
    content: '';
    pointer-events: none;
    position: absolute;
    inset: 0;
    box-shadow:
      inset 0 0 0 2px #f99587,
      inset 0 0 2rem #a8000066;
  }
  .out {
    filter: grayscale(0.65);
  }
  .pip {
    width: 44px;
    height: 44px;
    border-color: color-mix(in srgb, var(--owner), white 50%);
  }
  .damage-pips {
    left: 50%;
    transform: translateX(-50%);
  }
  /* A small number of active sources fit between the two fixed corner controls. */
  @container (min-width:280px) and (min-height:184px) {
    .damage-pips {
      display: flex;
    }
    .pip:not(.recorded),
    .recorded:nth-child(n + 4 of .recorded) {
      display: none;
    }
  }
  @container (min-width:345px) and (min-height:184px) {
    .compact-pips .damage-pips .pip {
      display: flex;
    }
  }
  @container (min-width:420px) and (min-height:184px) {
    .damage-pips .pip:nth-child(-n + 6) {
      display: flex;
    }
    .damage-pips .pip:nth-child(n + 7) {
      display: none;
    }
  }
  @container (max-width: 195px) {
    .icon-tool {
      height: min(44px, 40cqw);
      width: min(44px, 40cqw);
    }
    .damage-menu-button {
      left: 6cqw;
    }
    .icon-tool:not(.damage-menu-button) {
      right: 6cqw;
    }
    .player-name {
      max-width: 100%;
      padding: 0;
      font-size: 0.875rem;
    }
    .status-row {
      flex-wrap: wrap;
      justify-content: center;
      height: 46px;
      gap: 2px;
    }
    .status-chip {
      padding: 0 3px;
      height: 21px;
    }
    .change {
      top: auto;
      bottom: 56px;
      right: 50%;
      transform: translateX(50%);
    }
  }
  @container (max-height:224px) {
    .counter-readout {
      padding-top: 4px;
      padding-bottom: 54px;
    }
    .life-row {
      order: 1;
    }
    .player-meta-row {
      order: 2;
      display: flex;
      height: 1.5rem;
      width: calc(100% - 0.25rem);
      flex-shrink: 0;
      align-items: center;
      justify-content: center;
      gap: 0.25rem;
    }
    .player-name {
      font-size: 0.8125rem;
    }
    .status-chip {
      padding: 0 4px;
    }
    .status-row {
      height: 24px;
      flex-wrap: nowrap;
      gap: 2px;
    }
    .status-row:empty {
      display: none;
    }
  }
  @container (height < 128px) or ((max-width: 179px) and (max-height: 148px)) {
    .life-total {
      font-size: min(32px, 26cqh, 13cqw) !important;
    }
    .counter-readout {
      padding-bottom: 44px;
    }
    .icon-tool {
      width: 36px;
      height: 36px;
      bottom: 4px;
    }
    .damage-pips {
      display: none;
    }
  }
  @container (height < 128px) and (min-width:180px) {
    .counter-readout {
      padding: 2px 46px;
    }
    .player-meta-row {
      flex-direction: column;
      height: auto;
      gap: 0;
    }
    .icon-tool {
      bottom: calc(50% - 18px);
    }
    .change {
      top: 2px;
      right: 3px;
    }
  }
  @container (max-height:224px) and (max-width:200px) {
    .player-meta-row {
      flex-direction: column;
      height: auto;
      gap: 0;
    }
    .status-chip {
      padding: 0 2px;
    }
    .change {
      top: 2px;
      bottom: auto;
      right: 2px;
      transform: none;
      font-size: 11px;
    }
  }

  /* Keep the life row centred independently of the name, roles and corner tools. */
  @container (min-width: 180px) and (128px <= height <= 224px) {
    .counter-readout {
      --readout: min(42cqh, 22cqw, 4.5rem);
      padding: 0 4px;
    }
    .player-meta-row {
      position: absolute;
      bottom: calc(50% + var(--readout) / 2 + 5px);
      height: 1.5rem;
      flex-direction: row;
      gap: 4px;
    }
    .player-name {
      font-size: 0.9375rem;
    }
    .life-row {
      gap: min(10cqw, 4rem);
    }
    .life-row > .life-total[data-digits] {
      font-size: min(var(--readout), var(--fit, 100cqw));
    }
    .life-total[data-digits='3'] {
      --fit: 18cqw;
    }
    .life-total[data-digits='4'] {
      --fit: 15cqw;
    }
    .life-total[data-digits='5'] {
      --fit: 12cqw;
    }
    .life-row > span:not(.life-total) {
      font-size: min(10cqw, 20cqh, 2rem);
    }
    .icon-tool {
      width: 44px;
      height: 44px;
      bottom: 8px;
    }
    .change {
      top: auto;
      bottom: 6px;
      right: 50%;
      transform: translateX(50%);
    }
  }
  /* A wide name and four badges can need two lines above the centred total. */
  @container (180px <= width < 260px) and (128px <= height <= 224px) {
    .counter-readout {
      --readout: min(22cqw, 100cqh - 88px);
    }
    .player-meta-row {
      top: 0;
      bottom: calc(50% + var(--readout) / 2 + 2px);
      height: auto;
      flex-wrap: wrap;
      align-content: center;
      gap: 1px 4px;
    }
    .player-name {
      height: auto;
      font-size: 0.875rem;
      line-height: 1.15;
    }
    .status-row {
      height: 20px;
    }
    .status-chip {
      height: 100%;
      padding-inline: 3px;
    }
    .tool-count {
      top: auto;
      bottom: -4px;
      right: -4px;
    }
  }
  @container (min-width: 280px) and (184px <= height <= 224px) {
    .change {
      top: 6px;
      bottom: auto;
      right: 6px;
      transform: none;
    }
  }
</style>
