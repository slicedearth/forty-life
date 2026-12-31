<script lang="ts">
  import { PLAYER_COLORS } from './types'
  import type { Theme } from './layout'

  const {
    color,
    images = [],
    theme = 'artwork',
    focus = 50,
    shade = 47,
  }: {
    color: string
    images?: string[]
    theme?: Theme
    focus?: number
    shade?: number
  } = $props()

  const tones = ['#aa4040', '#bd6d2d', '#ad802f', '#237b61', '#247984', '#396dac', '#7354a7', '#aa466d']
  const index = $derived(Math.max(0, PLAYER_COLORS.indexOf(color)))
  const illustrated = $derived(theme === 'artwork' && images.length)
  const uid = $props.id()
  const stars = Array.from({ length: 38 }, (_, i) => ({
    x: (i * 73 + 19) % 360,
    y: (i * i * 37 + 9) % 141,
    size: i % 3 ? 0.7 : 1.3,
  }))
</script>

<div
  class={['scenery', { minimal: theme === 'minimal', classic: theme === 'classic' }]}
  style:--tone={tones[index]}
  aria-hidden="true"
>
  {#if theme === 'artwork'}
    <svg viewBox="0 0 360 220" preserveAspectRatio="xMidYMax slice" focusable="false">
      <defs>
        <path
          id={uid + '-pine'}
          d="M0 0 -5 13 -2 12 -8 23 -4 21 -11 34 -6 32 -14 44 -1 41V51H1V41L14 44 6 32 11 34 4 21 8 23 2 12 5 13Z"
        />
        <path id={uid + '-peak'} d="m0 186 43-53 12 5 26-48 17 17 7-6 27 41 37 27 18 41H0Z" />
        <path id={uid + '-tower'} d="M-8 0V-60h-2l10-38 10 38H8V0ZM-2 -50v12h4v-12Z" fill-rule="evenodd" />
      </defs>
      {#each stars as star}
        <circle cx={star.x} cy={star.y} r={star.size} fill="currentColor" opacity=".52" />
      {/each}
      <g stroke="currentColor" fill="none" opacity=".48" stroke-width=".8">
        <circle cx="180" cy="114" r="82" /><circle cx="180" cy="114" r="77" stroke-dasharray="2 6" />
        <path d="M180 17v30m-5-15 5-9 5 9-5 9zM94 52l22 19m128 0 22-19M79 111h40m122 0h40" />
        {#each [0, 1, 2, 3, 4] as n}
          <path
            d="M0 0Q25 94 95 98M360 0Q335 94 265 98"
            transform={'translate(0 ' + n * 5 + ')'}
            opacity=".25"
          />
        {/each}
      </g>
      {#if index === 0 || index === 2}
        <g fill="#150e12" opacity=".38">
          <use href={'#' + uid + '-peak'} x="-12" y="0" /><use
            href={'#' + uid + '-peak'}
            transform="translate(385 -18) scale(-1 1.1)"
          />
        </g>
        <path
          fill="currentColor"
          opacity=".38"
          d="m43 139 26-49 17 17 7-6 25 40-26-26-5 8-17-24-4 14-8-1zM330 134l-26-53-17 19-7-7-25 43 23-25 12 5 12-26 7 19 5-3z"
        />
        <path
          fill="#180d12"
          opacity=".64"
          d="m0 137 24-13 14 14 26 7 42 30 19-4 64 43 62-47 24 5 45-36 9 2 31-44v126H0Z"
        />
        <path fill="#120a0e" opacity=".57" d="m0 162 66 13 9 12 102 33h183v-77l-64 40-48 12-37 25H0Z" />
      {:else if index === 5 || index === 4}
        <path fill="currentColor" opacity=".68" d="M284 54a21 21 0 1 0 26 27 22 22 0 0 1-26-27Z" />
        <path fill="#071429" opacity=".62" d="m0 92 30 14 23 45 59 23H0zm360 17-19 14-12 26-58 24h89z" />
        <g fill="none" stroke="currentColor" opacity=".52" stroke-width="1">
          {#each Array(13) as _, i}
            <path
              d={`M0 ${175 + i * 4} q${40 + i} -9 90 0t90 0t90 0t90 0`}
              stroke-dasharray={`${((i * 11) % 37) + 3} ${((i * 13) % 23) + 3}`}
            />
          {/each}
        </g>
        <path fill="#081728" opacity=".8" d="m0 144 73 34 56 14H0zm360-15-54 45-40 8 94 4z" />
      {:else if index === 3}
        <path fill="#042622" opacity=".4" d="M0 104Q130 194 230 161L360 90V220H0Z" />
        {#each Array(37) as _, i}
          {const d = $derived(Math.abs(i - 18))}
          <use
            href={'#' + uid + '-pine'}
            transform={`translate(${i * 10} ${199 - d * 5 - ((i * 33) % 35)}) scale(${0.7 + d / 9})`}
            fill="#082720"
            opacity=".54"
          />
        {/each}
        {#each [0, 36, 71, 101, 247, 276, 322, 356] as x}
          <use
            href={'#' + uid + '-pine'}
            transform={`translate(${x} ${208 - Math.abs(180 - x) * 0.74}) scale(${Math.abs(180 - x) / 56})`}
            fill="#051d18"
            opacity=".8"
          />
        {/each}
      {:else}
        <g fill="#170f27" opacity=".59">
          {#each [10, 32, 62, 78, 89, 271, 293, 318, 345, 360] as x}
            <use
              href={'#' + uid + '-tower'}
              transform={`translate(${x} 206) scale(${0.61 + ((x * 31) % 90) / 91})`}
            />
          {/each}
          <path d="M0 155 117 181 171 220H0zm360-7-126 31-32 41h158z" />
        </g>
        <path fill="#100b1b" opacity=".7" d="m0 137 85 49 95 34H0zm360 28-97 28-69 27h166z" />
      {/if}
    </svg>
  {/if}
  {#if illustrated}
    <div class="art">
      {#each images as image}
        <img
          src={image}
          alt=""
          style:object-position={'50% ' + focus + '%'}
          onerror={(event) => {
            ;(event.currentTarget as HTMLImageElement).style.visibility = 'hidden'
          }}
          onload={(event) => {
            ;(event.currentTarget as HTMLImageElement).style.visibility = ''
          }}
        />
      {/each}
    </div>
    <div class="veil" style:--shade={shade / 100}></div>
  {/if}
</div>

<style>
  .scenery,
  svg,
  .art,
  .veil {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .scenery {
    container-type: size;
  }
  @container (aspect-ratio < 4/5) {
    svg {
      inset: auto 0 0;
      height: 100cqw;
    }
  }
  .scenery {
    color: color-mix(in srgb, var(--tone), white 64%);
    background: linear-gradient(
      155deg,
      color-mix(in srgb, var(--tone), black 29%),
      var(--tone) 56%,
      color-mix(in srgb, var(--tone), black 36%)
    );
  }
  .minimal {
    background: #080909;
  }
  .classic {
    background: color-mix(in srgb, var(--tone), black 10%);
  }
  .art {
    display: flex;
  }
  img {
    flex: 1;
    width: 0;
    height: 100%;
    object-fit: cover;
  }
  .veil {
    background: linear-gradient(0deg, #0006, transparent 38%, #0001 66%, #0005), rgb(0 0 0 / var(--shade));
  }
</style>
