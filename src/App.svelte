<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { ChevronDown, ChevronUp } from '@lucide/svelte'
  import SetupScreen from './lib/SetupScreen.svelte'
  import PlayerDetail from './lib/PlayerDetail.svelte'
  import CommanderDamageRows from './lib/CommanderDamageRows.svelte'
  import Modal from './lib/Modal.svelte'
  import ConfirmDialog from './lib/ConfirmDialog.svelte'
  import type { Player } from './lib/types'
  import { innerHeight, innerWidth } from 'svelte/reactivity/window'
  import { arrange, DEFAULT_TABLE, shiftSeat, type TableOptions } from './lib/layout'
  import { applyAction, describeChange, reverseAction, type Action, type Transaction } from './lib/actions'
  import { Library } from './lib/library.svelte'
  import { feedback, downloadFile, screenLock, tryMobileFullscreen } from './lib/platform'
  import LiveTable from './lib/LiveTable.svelte'
  import GameMenu from './lib/GameMenu.svelte'
  import Restore from './lib/Restore.svelte'
  import {
    MAX_HISTORY,
    preferences,
    createPlayers,
    resetPlayers,
    updatePlayerCommanders,
    addCommanderSlot,
    newGameId,
    setCommanderController,
    resolveLegacyDamage,
    type PlayerConfig,
  } from './lib/game'
  import { createPersistenceManager, type PersistenceStatus } from './lib/persistence'
  import { exportGameBackup, exportPodBackup, type ReviewedBackup } from './lib/backup'
  import {
    loadSavedPodResult,
    STORAGE_KEY,
    MAX_TRACKS,
    saveSavedPod,
    type SavedPod,
    type SavedState,
  } from './lib/storage'

  const persistence = createPersistenceManager({ sessionId: newGameId() })
  const loaded = persistence.load()
  const saved = loaded.state
  const loadedPod = loadSavedPodResult()

  const library = new Library()
  let setup = $state<SetupScreen>()
  let table = $state.raw<TableOptions>(saved?.table ?? DEFAULT_TABLE)
  let turn = $state.raw<SavedState['turn']>(saved?.turn)
  let menu = $state(false)
  let restoring = $state(false)
  let players = $state.raw<Player[]>(saved?.players ?? [])
  let originalPod = $state.raw<SavedPod | undefined>(saved?.originalPod)
  let lastPod = $state.raw<SavedPod | null>(loadedPod.pod)
  let startingLife = $state(saved?.startingLife ?? 40)
  let phase = $state<'setup' | 'game'>(saved && saved.players.length > 0 ? 'game' : 'setup')
  let history = $state.raw<{ entry: Transaction; message: string }[]>([])
  let detailPlayerId = $state<number | null>(null)
  let damageMenuPlayerId = $state<number | null>(null)
  let pendingAction = $state<'reset' | 'new' | 'takeover' | null>(null)
  let monarchId = $state<number | null>(saved?.monarchId ?? null)
  let initiativeId = $state<number | null>(saved?.initiativeId ?? null)
  let dayNight = $state<'day' | 'night'>(saved?.dayNight ?? 'day')
  let announcement = $state('')
  let persistenceStatus = $state<PersistenceStatus>(loaded.status)
  let podStatus = $state(loadedPod.status)
  let podPending = false
  let collapsed = $state(false)
  let clearPending = $state(false)
  let exportError = $state('')
  let gameId = $state(loaded.gameId ?? newGameId())
  let interactionEpoch = $state(0)
  const interactionKey = $derived(`${gameId}:${interactionEpoch}`)
  const modalOpen = $derived(
    menu || restoring || detailPlayerId !== null || damageMenuPlayerId !== null || pendingAction !== null
  )
  const stale = $derived(persistenceStatus === 'conflict')
  const protectedRecord = $derived(persistenceStatus === 'invalid' || persistenceStatus === 'unsupported')
  const protectedPod = $derived(podStatus === 'invalid' || podStatus === 'unsupported')
  const storageMessage = $derived.by(() => {
    if (stale) return 'Another tab changed the saved game. This tab is paused.'
    if (protectedRecord)
      return 'Saved game unreadable or from a newer version. Record kept. Playing in memory only.'
    if (persistenceStatus === 'unavailable') {
      if (clearPending) return 'Clearing failed. The old saved game may return after reload.'
      return 'Saving is unavailable. Changes may be lost on reload.'
    }
    if (protectedPod) return 'Saved pod unreadable or from a newer version. Original record kept.'
    if (podStatus === 'unavailable') return 'The last pod could not be saved or loaded.'
    return ''
  })
  $effect(() => {
    storageMessage
    collapsed = false
  })
  const wakeLock = screenLock()
  const requestHaptic = (duration?: number) => feedback(table.haptics, duration)

  onMount(() => {
    const handleVisibilityChange = () => {
      wakeLock.setVisible(document.visibilityState === 'visible')
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    const cancelPresses = () => { interactionEpoch += 1 }
    document.addEventListener('fullscreenchange', cancelPresses)
    const handleStorage = (event: StorageEvent) => {
      const result = persistence.handleStorageEvent(event)
      if (result.status === 'conflict') pauseForConflict()
    }
    window.addEventListener('storage', handleStorage)
    wakeLock.setVisible(document.visibilityState === 'visible')
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      document.removeEventListener('fullscreenchange', cancelPresses)
      window.removeEventListener('storage', handleStorage)
      wakeLock.dispose()
    }
  })

  // Track the immutable game fields, never write on load or on an explicit tab handoff.
  let skipSave = true
  $effect(() => {
    const snapshot = currentState()
    const playing = phase === 'game'
    if (skipSave) {
      skipSave = false
      return
    }
    if (playing) untrack(() => persist(snapshot))
  })

  $effect(() => {
    wakeLock.setActive(phase === 'game' && !stale)
  })

  function announce(message: string) {
    announcement = message
  }

  function pauseForConflict() {
    persistenceStatus = 'conflict'
    interactionEpoch += 1
    detailPlayerId = null
    damageMenuPlayerId = null
    pendingAction = null
    menu = false
    restoring = false
  }

  function canEdit(): boolean {
    if (protectedRecord) return true
    if (stale) return false
    if (persistence.check().status !== 'conflict') return true
    pauseForConflict()
    return false
  }

  function currentState(): SavedState {
    return { gameId, players, startingLife, monarchId, initiativeId, dayNight, table, turn, originalPod }
  }

  function savePod() {
    if (!podPending || !lastPod || protectedPod) return
    if (podStatus === 'unavailable') {
      podStatus = loadSavedPodResult().status
      if (protectedPod || podStatus === 'unavailable') return
    }
    podPending = !saveSavedPod(lastPod)
    podStatus = podPending ? 'unavailable' : 'loaded'
  }

  function persist(snapshot: SavedState) {
    if (stale || protectedRecord) return
    persistenceStatus = persistence.save(snapshot).status
    if (stale) pauseForConflict()
    else if (persistenceStatus === 'saved' && podStatus !== 'unavailable') savePod()
  }

  function retryStorage() {
    if (phase === 'game') persist(currentState())
    else if (clearPending) {
      persistenceStatus = persistence.clear(gameId).status
      clearPending = persistenceStatus !== 'saved'
    } else if (!protectedRecord) persistenceStatus = persistence.load().status

    if (stale) return pauseForConflict()
    if (podPending && (phase === 'setup' || persistenceStatus === 'saved')) savePod()
    else if (!podPending && podStatus === 'unavailable') {
      const result = loadSavedPodResult()
      lastPod = result.pod
      podStatus = result.status
    }
  }

  function takeover() {
    const latest = persistence.takeover()
    if (latest.status === 'unavailable' || latest.status === 'conflict') {
      exportError = 'Cannot read the latest game yet. Try again when storage is available.'
      return
    }
    skipSave = true
    const state = latest.state
    players = state?.players ?? []
    table = state?.table ?? DEFAULT_TABLE
    turn = state?.turn
    originalPod = state?.originalPod
    startingLife = state?.startingLife ?? 40
    gameId = latest.gameId ?? newGameId()
    monarchId = state?.monarchId ?? null
    initiativeId = state?.initiativeId ?? null
    dayNight = state?.dayNight ?? 'day'
    phase = state ? 'game' : 'setup'
    const pod = loadSavedPodResult()
    lastPod = pod.pod
    podStatus = pod.status
    podPending = false
    history = []
    interactionEpoch += 1
    persistenceStatus = latest.status
    clearPending = false
    exportError = ''
    announce('Loaded the latest saved state.')
  }

  function download(json: string, filename: string) {
    downloadFile(json, filename)
    exportError = ''
    announce('Download requested. Check your browser downloads.')
  }

  function downloadBackup() {
    try {
      const data = phase === 'setup' && lastPod ? exportPodBackup(lastPod) : exportGameBackup(currentState())
      if (data.status !== 'exported') throw new Error('Invalid backup')
      download(data.json, data.filename)
    } catch {
      exportError = 'Backup download is unavailable. You can still play.'
    }
  }

  function downloadStoredRecord() {
    try {
      const raw = globalThis.localStorage.getItem(STORAGE_KEY)
      if (raw === null) throw new Error('No saved record')
      const json = JSON.stringify({ format: 'forty-life-unparsed-record', version: 1, raw }, null, 2)
      download(json, 'forty-life-saved-record.json')
    } catch {
      exportError = 'The saved record could not be downloaded.'
    }
  }

  function restore(backup: ReviewedBackup) {
    if (backup.kind === 'pod') {
      if (phase !== 'setup') return 'Open the setup screen to restore a pod.'
      setup?.usePod(backup.pod)
      restoring = false
      return
    }
    if (protectedRecord || stale) return 'Resolve the existing saved record first.'
    const state = { ...backup.state, originalPod: backup.pod }
    const result = persistence.restore(state)
    if (result.status === 'conflict') return pauseForConflict()
    if (result.status !== 'saved') return 'Could not confirm the save. Your current table remains open.'
    skipSave = true
    gameId = state.gameId
    players = state.players
    table = state.table ?? DEFAULT_TABLE
    startingLife = state.startingLife
    turn = state.turn
    originalPod = state.originalPod
    monarchId = state.monarchId
    initiativeId = state.initiativeId
    dayNight = state.dayNight
    history = []
    interactionEpoch++
    clearPending = false
    podPending = false
    persistenceStatus = 'saved'
    phase = 'game'
    menu = false
    restoring = false
    exportError = ''
    announce('Backup restored.')
  }

  function startGame(pod: SavedPod) {
    if (!canEdit()) return
    lastPod = pod
    originalPod = pod
    table = pod.table ?? DEFAULT_TABLE
    turn = undefined
    podPending = true
    clearPending = false
    startingLife = pod.startingLife
    interactionEpoch += 1
    players = createPlayers(pod.players, startingLife, gameId)
    history = []
    monarchId = null
    initiativeId = null
    dayNight = 'day'
    phase = 'game'
    tryMobileFullscreen()
  }

  function dispatch(action: Action) {
    if (!canEdit()) return
    const result = applyAction(players, action)
    if (!result.entry) return
    players = result.players
    const message = describeChange(players, result.entry)
    history = [...history.slice(1 - MAX_HISTORY), { entry: result.entry, message }]
    announce(message)
    requestHaptic()
  }

  function updateCommanderDamage(playerId: number, commanderId: string, delta: number) {
    dispatch({ type: 'commanderDamage', playerId, commanderId, delta })
  }

  function editPlayer(player: Player, config: PlayerConfig) {
    if (!canEdit()) return
    const next = players.map((p) =>
      p !== player
        ? p
        : {
            ...p,
            ...preferences(config),
            name: config.name,
            color: config.color,
          }
    )
    players = updatePlayerCommanders(next, player.id, config.commanders, gameId)
  }

  function toggleCounter(player: Player, name: string) {
    if (!canEdit()) return
    const current = player.counters ?? []
    const found = current.find((c) => c.name.toLowerCase() === name.toLowerCase())
    if (found?.value || (!found && current.length >= MAX_TRACKS)) return
    const counters = found ? current.filter((c) => c !== found) : [...current, { name, value: 0 }]
    if (found)
      history = history.filter(
        ({ entry }) => entry.type !== 'track' || entry.playerId !== player.id || entry.name !== found.name
      )
    players = players.map((p) => (p === player ? { ...p, counters } : p))
  }

  function toggleOut(player: Player) {
    if (!canEdit()) return
    players = players.map((p) => (p === player ? { ...p, out: !p.out } : p))
    if (turn?.playerId === player.id) turn = undefined
    detailPlayerId = null
    announce(player.name + (player.out ? ' reinstated.' : ' marked eliminated.'))
  }

  function setMonarch(id: number) {
    if (!canEdit()) return
    const player = players.find((candidate) => candidate.id === id)
    const takingMonarch = monarchId !== id
    monarchId = takingMonarch ? id : null
    if (player)
      announce(takingMonarch ? `${player.name} is the monarch.` : `${player.name} is no longer the monarch.`)
    requestHaptic()
  }

  function setInitiative(id: number) {
    if (!canEdit()) return
    const player = players.find((candidate) => candidate.id === id)
    const takingInitiative = initiativeId !== id
    initiativeId = takingInitiative ? id : null
    if (player) {
      announce(
        takingInitiative
          ? `${player.name} has the initiative.`
          : `${player.name} no longer has the initiative.`
      )
    }
    requestHaptic()
  }

  function toggleDayNight() {
    if (!canEdit()) return
    dayNight = dayNight === 'day' ? 'night' : 'day'
    announce(`It is now ${dayNight}.`)
    requestHaptic()
  }

  function undo() {
    if (!canEdit()) return
    if (history.length === 0) return
    const { entry } = history[history.length - 1]
    const player =
      entry.type === 'group' ? null : players.find((candidate) => candidate.id === entry.playerId)
    history = history.slice(0, -1)
    players = reverseAction(players, entry)
    let label: string = entry.type
    if ('commanderId' in entry) {
      const owner = players.find((p) => p.commanders.some((c) => c.id === entry.commanderId))
      const slot = owner?.commanders.findIndex((c) => c.id === entry.commanderId) ?? -1
      label = entry.type === 'commanderDamage' ? 'commander damage' : 'commander tax'
      if (owner && slot >= 0) label += ` (${owner.name}, slot ${slot + 1})`
    }
    announce(`Undid the last ${label} change${player ? ` for ${player.name}` : ''}.`)
    requestHaptic()
  }

  function allocateDamage(recipientId: number, ownerId: number, allocations: Record<string, number>) {
    if (!canEdit()) return
    const resolved = resolveLegacyDamage(players, recipientId, ownerId, allocations)
    if (resolved === players) return
    players = resolved
    history = history.filter(
      ({ entry }) =>
        entry.type !== 'commanderDamage' ||
        entry.playerId !== recipientId ||
        !(entry.commanderId in allocations)
    )
    announce('Legacy commander damage allocated. Prior changes to those damage totals cannot be undone.')
  }

  function resetGame() {
    if (!canEdit()) return
    interactionEpoch += 1
    detailPlayerId = null
    damageMenuPlayerId = null
    menu = false
    turn = undefined
    players = resetPlayers(players, startingLife)
    history = []
    monarchId = null
    initiativeId = null
    dayNight = 'day'
    announce('Game reset.')
    requestHaptic(16)
  }

  function newGame() {
    if (!canEdit()) return
    interactionEpoch += 1
    detailPlayerId = null
    damageMenuPlayerId = null
    menu = false
    turn = undefined
    const nextId = newGameId()
    if (!protectedRecord) {
      persistenceStatus = persistence.clear(nextId).status
      if (stale) return pauseForConflict()
      clearPending = persistenceStatus !== 'saved'
    }
    originalPod = undefined
    gameId = nextId
    players = []
    history = []
    monarchId = null
    initiativeId = null
    dayNight = 'day'
    announcement = ''
    phase = 'setup'
  }

  const plan = $derived(
    arrange(players.length, table.layout, (innerHeight.current ?? 0) > (innerWidth.current ?? 0))
  )
  function seatAngle(player: Player) {
    const i = players.indexOf(player)
    return ((plan.seats[i]?.angle ?? 0) + (player.rotation ?? 0)) % 360
  }
  const detailPlayer = $derived(players.find((p) => p.id === detailPlayerId) ?? null)
  const damageMenuPlayer = $derived(players.find((p) => p.id === damageMenuPlayerId) ?? null)
</script>

<main
  class="relative flex h-dvh flex-col w-full overflow-hidden bg-bg"
  style="padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)"
>
  <span class="sr-only" aria-live="polite" aria-atomic="true" data-game-announcement>
    {announcement}
  </span>
  {#if storageMessage || exportError}
    <aside class="max-h-[32dvh] shrink-0 overflow-auto bg-amber-950 px-3 text-sm text-amber-100">
      <div class="mx-auto flex max-w-2xl items-start gap-2">
        <div class="min-w-0 flex-1 py-2">
          <p role="status" aria-live="polite" class={{ truncate: collapsed }}>{storageMessage} {exportError}</p>
          {#if !collapsed}
            <div class="mt-1 flex flex-wrap gap-2">
              {#if stale}
                <button
                  type="button"
                  class="min-h-11 underline"
                  onclick={(event) => {
                    event.currentTarget.focus()
                    pendingAction = 'takeover'
                  }}
                >
                  Review takeover
                </button>
              {:else if persistenceStatus === 'unavailable' || podStatus === 'unavailable'}
                <button type="button" class="min-h-11 underline" onclick={retryStorage}>Retry storage</button>
              {/if}
              {#if protectedRecord}
                <button type="button" class="min-h-11 underline" onclick={downloadStoredRecord}>
                  Download saved record
                </button>
              {/if}
              {#if phase === 'game'}
                <button type="button" class="min-h-11 underline" onclick={downloadBackup}>
                  Download backup
                </button>
              {/if}
            </div>
          {/if}
        </div>
        <button
          type="button"
          class="grid size-11 place-items-center"
          aria-expanded={!collapsed}
          aria-label="Storage options"
          title="Storage options"
          onclick={() => {
            collapsed = !collapsed
          }}
        >
          {#if collapsed}<ChevronDown size={18} />{:else}<ChevronUp size={18} />{/if}
        </button>
      </div>
    </aside>
  {/if}
  {#if phase === 'setup'}
    <SetupScreen
      bind:this={setup}
      {library}
      defaults={table}
      {lastPod}
      onStart={startGame}
      onExport={downloadBackup}
      onRestore={() => (restoring = true)}
    />
  {:else}
    <div class="relative min-h-0 w-full flex-1" style="container: board / size">
      <LiveTable
        {players}
        {table}
        {plan}
        {turn}
        {dayNight}
        {initiativeId}
        {monarchId}
        interactionKey={interactionKey + ':' + modalOpen}
        disabled={stale}
        canUndo={history.length > 0}
        onLife={(playerId, delta) => dispatch({ type: 'life', playerId, delta })}
        onDetails={(id) => (detailPlayerId = id)}
        onDamage={updateCommanderDamage}
        onMenuDamage={(id) => (damageMenuPlayerId = id)}
        onUndo={undo}
        onMenu={() => (menu = true)}
        onDayNight={toggleDayNight}
      />
      {#if menu}
        <GameMenu
          {players}
          {table}
          {turn}
          {announcement}
          {exportError}
          history={history.map((e) => e.message)}
          onGroup={(ids, delta) => dispatch({ type: 'group', ids, delta })}
          onUndo={undo}
          onSettings={(value) => {
            if (canEdit()) table = value
          }}
          onTurn={(value) => {
            if (canEdit()) turn = value
          }}
          onExport={downloadBackup}
          onRestore={() => (restoring = true)}
          onConfirm={(action) => (pendingAction = action)}
          onClose={() => (menu = false)}
        />
      {/if}
      {#if detailPlayer}
        <PlayerDetail
          player={detailPlayer}
          opponents={players}
          angle={seatAngle(detailPlayer)}
          {library}
          onEdit={(config) => editPlayer(detailPlayer, config)}
          onToggle={(name) => toggleCounter(detailPlayer, name)}
          onTrack={(name, delta) => dispatch({ type: 'track', playerId: detailPlayer.id, name, delta })}
          onSwap={(target) => {
            if (canEdit()) players = shiftSeat(players, players.indexOf(detailPlayer), target)
          }}
          onToggleOut={() => toggleOut(detailPlayer)}
          isMonarch={monarchId === detailPlayer.id}
          isInitiative={initiativeId === detailPlayer.id}
          onClose={() => (detailPlayerId = null)}
          onLifeChange={(delta) => dispatch({ type: 'life', playerId: detailPlayer.id, delta })}
          onPoisonChange={(delta) => dispatch({ type: 'poison', playerId: detailPlayer.id, delta })}
          onCommanderDamageChange={(commanderId, delta) =>
            updateCommanderDamage(detailPlayer.id, commanderId, delta)}
          onCommanderTaxChange={(commanderId, delta) =>
            dispatch({ type: 'commanderTax', playerId: detailPlayer.id, commanderId, delta })}
          onAddCommander={() => {
            if (canEdit()) players = addCommanderSlot(players, detailPlayer.id, gameId)
          }}
          onControllerChange={(commanderId, controllerId) => {
            if (canEdit()) players = setCommanderController(players, commanderId, controllerId)
          }}
          onExport={downloadBackup}
          {exportError}
          {announcement}
          onResolveLegacy={(ownerId, allocations) => allocateDamage(detailPlayer.id, ownerId, allocations)}
          onSetMonarch={() => setMonarch(detailPlayer.id)}
          onSetInitiative={() => setInitiative(detailPlayer.id)}
        />
      {/if}

      {#if damageMenuPlayer}
        <Modal
          title="Commander damage"
          description="Damage taken by {damageMenuPlayer.name}; 21 from one commander is lethal."
          angle={seatAngle(damageMenuPlayer)}
          onClose={() => (damageMenuPlayerId = null)}
        >
          <span class="sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>
          <CommanderDamageRows
            player={damageMenuPlayer}
            opponents={players}
            onResolveLegacy={(ownerId, allocations) =>
              allocateDamage(damageMenuPlayer.id, ownerId, allocations)}
            onQuickDamage={(commanderId, delta) =>
              updateCommanderDamage(damageMenuPlayer.id, commanderId, delta)}
          />
        </Modal>
      {/if}

      {#if pendingAction === 'reset'}
        <ConfirmDialog
          title="Reset this game?"
          message="Return every player to {startingLife} life and clear counters, commander damage, commander tax, roles, and day/night."
          confirmLabel="Reset game"
          onCancel={() => (pendingAction = null)}
          onConfirm={() => {
            pendingAction = null
            resetGame()
          }}
        />
      {:else if pendingAction === 'new'}
        <ConfirmDialog
          title="Start a new game?"
          message="End this game and return to setup. The current game state will be cleared."
          confirmLabel="New game"
          destructive
          onCancel={() => (pendingAction = null)}
          onConfirm={() => {
            pendingAction = null
            newGame()
          }}
        />
      {/if}
    </div>
  {/if}
  {#if restoring}
    <Restore playing={phase === 'game'} onConfirm={restore} onClose={() => (restoring = false)} />
  {/if}
  {#if pendingAction === 'takeover'}
    <ConfirmDialog
      title="Take control of saving?"
      message="Load the latest saved game and discard this tab's unsaved changes and Undo history. No games will be merged or overwritten."
      confirmLabel="Take control"
      onCancel={() => {
        pendingAction = null
      }}
      onConfirm={() => {
        pendingAction = null
        takeover()
      }}
    />
  {/if}
</main>
