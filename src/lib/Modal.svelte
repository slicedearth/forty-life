<script module lang="ts">
  const modalStack: HTMLDialogElement[] = []
</script>

<script lang="ts">
  import { onMount, type Snippet } from 'svelte'
  import { X } from '@lucide/svelte'

  interface Props {
    title: string
    description?: string
    rotate?: boolean
    angle?: number
    onClose: () => void
    children: Snippet
  }

  const { title, description, rotate = false, angle = 0, onClose, children }: Props = $props()
  const id = $props.id()
  let dialog: HTMLDialogElement
  let closeButton: HTMLButtonElement
  let closeRequested = false
  let backdropPointer: number | undefined

  function requestClose() {
    if (closeRequested || modalStack.at(-1) !== dialog) return
    closeRequested = true
    onClose()
  }

  function outside(event: PointerEvent) {
    const bounds = dialog.getBoundingClientRect()
    return event.clientX < bounds.left || event.clientX > bounds.right
      || event.clientY < bounds.top || event.clientY > bounds.bottom
  }

  function focusableElements() {
    return [...dialog.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex], [contenteditable="true"]'
    )].filter(element => element.tabIndex >= 0
      && !element.matches(':disabled, [aria-disabled="true"]')
      && !element.closest('[inert], [hidden]')
      && element.getClientRects().length > 0
      && getComputedStyle(element).visibility === 'visible')
  }

  function trapTab(event: KeyboardEvent) {
    if (event.key !== 'Tab' || modalStack.at(-1) !== dialog) return
    const focusable = focusableElements()
    // WebKit can otherwise skip buttons and move focus into the browser chrome.
    event.preventDefault()
    if (!focusable.length) return dialog.focus()
    const index = focusable.findIndex(element => element === document.activeElement)
    const next = event.shiftKey ? (index <= 0 ? focusable.length - 1 : index - 1)
      : (index + 1) % focusable.length
    focusable[next].focus()
  }

  onMount(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.showModal()
    modalStack.push(dialog)
    const initial = focusableElements().find(element => element.hasAttribute('data-initial-focus'))
    ;(initial ?? closeButton).focus({ preventScroll: true })
    return () => {
      const wasTop = modalStack.at(-1) === dialog
      const index = modalStack.indexOf(dialog)
      if (index >= 0) modalStack.splice(index, 1)
      if (dialog.open) dialog.close()
      const top = modalStack.at(-1)
      // Never steal focus from a newer dialog, or focus an inert/disconnected opener.
      if (wasTop && previousFocus?.isConnected && !previousFocus.closest('[inert]')
        && (!top || top.contains(previousFocus))) {
        previousFocus.focus({ preventScroll: true })
      } else if (wasTop && top && !top.contains(document.activeElement)) {
        top.focus({ preventScroll: true })
      }
    }
  })
</script>

<dialog
  bind:this={dialog}
  class={{ sideways: angle % 180 !== 0 }}
  style:--angle={angle+'deg'}
  aria-labelledby={`${id}-title`}
  aria-describedby={description ? `${id}-description` : undefined}
  onkeydown={trapTab}
  oncancel={(event) => {
    event.preventDefault()
    requestClose()
  }}
  onclose={requestClose}
  onpointerdown={(event) => {
    backdropPointer = event.button === 0 && event.target === dialog && outside(event)
      ? event.pointerId : undefined
  }}
  onpointerup={(event) => {
    const dismiss = backdropPointer === event.pointerId && event.target === dialog && outside(event)
    backdropPointer = undefined
    if (dismiss) requestClose()
  }}
  onpointercancel={() => { backdropPointer = undefined }}
>
  <div class={['modal-content', { rotated: rotate || angle === 180 }]}>
    <header class="flex items-center justify-between gap-3 border-b border-white/10 p-4">
      <h2 id={`${id}-title`} class="min-w-0 break-words display text-xl">{title}</h2>
      <button bind:this={closeButton} type="button" aria-label="Close" title="Close" class="modal-close" onclick={requestClose}>
        <X size={19} strokeWidth={2.25} />
      </button>
    </header>
    {#if description}
      <p id={`${id}-description`} class="sr-only">{description}</p>
    {/if}
    <div class="p-4">{@render children()}</div>
  </div>
</dialog>

<style>
  dialog {
    position: fixed;
    inset: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
    --dialog-height: calc(100dvh - 1.5rem - env(safe-area-inset-top) - env(safe-area-inset-bottom));
    width: min(32rem, calc(100vw - 1.5rem - env(safe-area-inset-left) - env(safe-area-inset-right)));
    max-width: none;
    max-height: var(--dialog-height);
    margin: auto;
    padding: 0;
    border: 0;
    overflow: visible;
    background: transparent;
    color: white;
  }

  dialog.sideways {
    --width: calc(100dvw - 1.5rem - env(safe-area-inset-left) - env(safe-area-inset-right));
    width: min(32rem, var(--dialog-height));
    max-height:var(--width);
    inset:calc((100dvh + env(safe-area-inset-top) - env(safe-area-inset-bottom)) / 2)
      auto auto calc((100dvw + env(safe-area-inset-left) - env(safe-area-inset-right)) / 2);
    margin:0;
    transform:translate(-50%, -50%) rotate(var(--angle));
  }
  .sideways .modal-content { max-height:var(--width); }

  dialog::backdrop {
    background: rgb(0 0 0 / 0.8);
    backdrop-filter: blur(4px);
  }

  .modal-content {
    width: 100%;
    max-height: var(--dialog-height);
    overflow-y: auto;
    overflow-wrap: anywhere;
    overscroll-behavior: contain;
    border: 1px solid rgb(255 255 255 / 0.15);
    border-radius: 0.5rem;
    background: var(--color-surface, #15171c);
    box-shadow: 0 25px 50px rgb(0 0 0 / 0.5);
  }

  .rotated {
    transform: rotate(180deg);
  }

  header { position:sticky; top:0; z-index:3; background:var(--color-surface); padding-block:0.55rem; }
  .modal-close {
    display: flex;
    width: 2.75rem;
    height: 2.75rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    color: rgb(255 255 255 / 0.7);
  }

  .modal-close:hover {
    color: white;
    background: rgb(255 255 255 / 0.1);
  }

  .modal-close:focus-visible {
    outline: 2px solid var(--color-accent, #22d3ee);
    outline-offset: 2px;
  }
</style>
