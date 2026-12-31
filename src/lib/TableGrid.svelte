<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { arrange } from './layout'

  const {
    plan,
    rotations,
    preview = false,
    children,
    tools,
  }: {
    plan: ReturnType<typeof arrange>
    rotations: number[]
    preview?: boolean
    children: Snippet<[number, number]>
    tools: Snippet
  } = $props()
</script>

<div class={['table-grid', { preview, vertical: plan.vertical }]}>
  {#each plan.seats as seat, index}
    {const angle = $derived((seat.angle + rotations[index]) % 360)}
    <div
      class={['cell', { second: index >= plan.first }]}
      style:left={seat.x * 100 + '%'}
      style:top={seat.y * 100 + '%'}
      style:width={seat.w * 100 + '%'}
      style:height={seat.h * 100 + '%'}
    >
      <div
        class={['seat', { sideways: !preview && angle % 180 !== 0 }]}
        style:transform={'translate(-50%,-50%) rotate(' + (preview ? 0 : angle) + 'deg)'}
      >
        {@render children(index, angle)}
      </div>
    </div>
  {/each}
  <div class="tools">{@render tools()}</div>
</div>

<style>
  .table-grid {
    position: absolute;
    inset: 0;
  }
  .table-grid:not(.preview) {
    --rail: 46px;
    height: calc(100% - var(--rail));
  }
  .table-grid.vertical:not(.preview) {
    --tools-direction: column;
    --tools-gap: clamp(0px, calc((100cqh - 180px) / 3), 12px);
    width: calc(100% - var(--rail));
    height: 100%;
  }
  .cell {
    position: absolute;
    container-type: size;
  }
  .table-grid:not(.preview, .vertical) .cell {
    translate: 0 var(--offset);
  }
  .vertical:not(.preview) .cell {
    translate: var(--offset) 0;
  }
  .cell {
    --offset: 0px;
  }
  .cell.second {
    --offset: var(--rail);
  }
  .seat {
    position: absolute;
    left: 50%;
    top: 50%;
    height: 100%;
    width: 100%;
    overflow: hidden;
    padding: 1px;
  }
  .seat.sideways {
    height: 100cqw;
    width: 100cqh;
  }
  .tools {
    position: absolute;
    display: grid;
    place-items: center;
    z-index: 5;
  }
  .table-grid:not(.vertical, .preview) .tools {
    top: 50%;
    width: 100%;
    height: var(--rail);
  }
  .vertical:not(.preview) .tools {
    left: 50%;
    width: var(--rail);
    height: 100%;
  }
  .preview .tools {
    inset: 0;
    pointer-events: none;
  }

  /* In short landscape the scarce dimension is height, not width. Keep both
     rows full-height and put the controls outside the last column of seats. */
  @container board (min-width: 540px) and (max-height: 500px) and (min-height: 180px) and (min-aspect-ratio: 3/2) {
    .table-grid:not(.preview, .vertical) {
      --rail: 52px;
      --tools-direction: column;
      --tools-gap: clamp(0px, calc((100cqh - 180px) / 3), 18px);
      width: calc(100% - var(--rail));
      height: 100%;
    }
    .table-grid:not(.preview, .vertical) .cell.second {
      --offset: 0px;
    }
    .table-grid:not(.preview, .vertical) .tools {
      left: 100%;
      top: 0;
      width: var(--rail);
      height: 100%;
    }
  }
</style>
