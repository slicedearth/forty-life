<div align="center">

# 🃏 Forty Life

**A fast, touch-friendly life counter for Magic: The Gathering.**

Built for one shared device passed around the table — no accounts, no ads, no server.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Svelte 5](https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white)](https://svelte.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)

</div>

---

## Contents

- [Features](#features)
- [Getting started](#getting-started)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Built with](#built-with)
- [Testing](#testing)
- [Local data and backups](#local-data-and-backups)
- [Icons and native preparation](#icons-and-native-preparation)
- [Card data and artwork credits](#card-data-and-artwork-credits)
- [License](#license)

## Features

### 🪑 Seating-aware layout

- Choose 2–6 players. **Auto** uses opposing rows, switching to the long sides of a tall screen for five or six. **Rows**, **Sides** and **Around** set the seating explicitly.
- Select a preview seat to change its name, colour, commander art, position or rotation. Names in the preview stay upright; arrows indicate the player's side. In play the seat and its dialogs turn towards the player.
- **Table settings** offers Artwork, Classic colours or Minimal, plus Off, Light and Strong haptic preferences. Artwork uses local vector scenery by default. No remote art is required.
- Choose Standard (20) or Commander (40), or enter a whole number from 1 to 9999. Life can go down to -9999. Life, poison, commander damage and tax cap at 9999; only life can be negative.

### ❤️ Life tracking that scales with the screen

- Tap the left half of a counter (marked "−") to lose life, the right half ("+") to gain it — hold either side to rapidly change life by 5
- Life totals and the +/− indicators share a row. Larger or negative totals use smaller type. Enter and Space activate the focused life or damage control once.
- Rapid taps show a brief running life delta. Haptic feedback is optional where supported.
- Player details has **Counters**, **Damage** and **Player** views. Adjust by 1, 5, 10 or an exact amount. Add up to 12 named counters per player; a counter can be removed at zero, dropping only its own Undo entries.
- The toolbar keeps Undo, Game menu and Day/Night within reach. On short landscape screens with opposing rows it moves to the right edge, leaving the full height for players. **Group life** applies the chosen amount to selected active seats. One Undo reverses the entire adjustment, including partial changes at the limits.
- On touch-first devices, **Start game** requests full screen when supported. If the browser declines, play starts normally. Reloading a saved game does not request full screen. The four-corners button beside **Start game** or in the live toolbar enters or exits full screen without restarting the game or clearing Undo.
- **Randomiser** rolls D4 through D20, flips a coin or picks an active player. **Turns** is an optional manual marker that follows seat order, skipping eliminated seats. Marking the current player out stops the marker. Reinstating a player keeps their totals. These tools do not adjudicate game rules.

### 🎨 Live commander art via Scryfall

- Search [Scryfall](https://scryfall.com/) for commander artwork using the `is:commander` query prefix; search suggestions are not a deck or pairing legality engine
- In Artwork mode, a selected image becomes the seat background. Its crop position and dimming are adjustable.
- **Partner**, **Partner with**, **Choose a Background**, **Friends forever**, and **Doctor's companion / Time Lord Doctor** supply second-slot suggestions from card metadata and rules text; verify the actual pairing and format rules separately
- Empty searches and connection failures are shown separately. If you skip art or an image fails to load, the seat keeps its local scenery and player colour.

### ☠️ Everything else a Commander pod needs

- **Poison counters**, tracked per player (10 is lethal)
- **Commander damage** is entered manually per recipient and commander, including your own commander under another player's control. Recording damage does **not** subtract life. [21 combat damage from one commander](https://magic.wizards.com/en/formats/commander) is lethal; [partners are counted separately](https://magic.wizards.com/en/news/feature/mystery-booster-commander-edition-release-notes), so 11 from one and 10 from the other are not lethal together.
- **Commander tax** changes in two-mana steps per slot. Every player has one slot even without artwork. Add another in player details, with or without art. Names and art can be identical. Changing art or controller preserves identity, damage and tax. Use New Game for a different roster.
- The crossed-swords menu lists all commander sources. Wider seats add thumbnail shortcuts where space allows. Shortcuts do not change how damage is recorded.
- **The Monarch** and **the Initiative**, each toggled from a player's detail panel with a passive crown/key badge showing who currently holds it
- **Day/Night** is a manually toggled visual theme, not automatic tracking of Magic's day/night rules
- **Lethal-state emphasis** highlights a counter when life reaches 0, poison reaches 10, or commander damage reaches 21

### 📱 Built for a phone on the table, not just a desktop

- Local Chromium and WebKit tests cover 320px portrait and short landscape layouts with 2–6 players, enlarged text and reduced-height dialogs. These are simulations, not physical device, virtual keyboard or screen reader certification.
- Respects notches and home indicators via `env(safe-area-inset-*)`
- Supports standalone installation with a home-screen icon in browsers that offer it
- Offline launches at the app root require a successful service-worker installation and retained browser caches. The production build versions the shell, icons, manifest and chunks together. A failed upgrade leaves the previous complete release in place. New Scryfall searches and uncached art still require a connection.
- Requests a screen wake lock only while a game is active and the page is visible, where supported. The browser can deny or release it; keeping the display awake is not guaranteed
- Announces life, counter, role, damage, and undo changes through an assistive live region
- Responsive layouts are covered by the mobile browser suite; this is not a guarantee for every device, zoom level, or orientation

### ↩️ Forgiving by default

- History keeps the last 50 applied life, poison, commander damage, tax or custom counter changes in memory. Each applied hold step is one change. Roles, theme, turn, elimination, controller and presentation edits are excluded. Reload, taking over another tab's state, Reset and New Game clear history.
- Reset Life keeps the roster and artwork but resets totals, roles, controllers, damage, tax, elimination, turns and Day/Night (Day). New Game ends the game and returns to setup.
- Reset and New Game use clear in-app confirmation dialogs instead of browser prompts
- Setup can reuse the last pod's **original game-start setup** (names, colors, commanders, player count, and starting life), not subsequent in-game edits or old counters
- Browser storage is optional. A saved game can resume after reload when storage succeeds, but blocked storage, quota errors, cleared site data, and conflicting tabs can prevent reliable persistence. Treat storage-failure and conflict warnings as a reason to review the state, not as a save guarantee

## Getting started

Use **Node.js 24** (the version in `.nvmrc`) and its bundled npm. With nvm, run `nvm install 24` and `nvm use 24` first.

```bash
git clone https://github.com/slicedearth/forty-life.git
cd forty-life
npm ci
npm run dev
```

Open the printed localhost URL on the same computer. To deliberately expose the dev server to a phone on a trusted LAN, stop it and run:

```bash
npm run dev -- --host 0.0.0.0
```

Open the printed network URL on the phone. This exposes the dev server to reachable network peers; do not enable it on an untrusted network or forward the port publicly. Plain LAN HTTP may not support secure-context features such as wake lock and service workers.

## Commands

| Command             | Action                                       |
| :------------------ | :-------------------------------------------- |
| `npm ci`            | Installs the exact locked dependencies         |
| `npm run dev`       | Starts the local dev server                    |
| `npm run build`     | Builds the production site to `./dist/`        |
| `npm run preview`   | Previews the production build locally          |
| `npm run check`     | Checks the app, tests, tools and service worker |
| `npm run verify`    | Runs unit tests, checks, build and browser tests |
| `npm run test:coverage` | Checks core modules against V8 coverage thresholds |

## Project structure

```
src/
├── App.svelte                  # Top-level game state: players, history, monarch/initiative, day/night
├── main.ts                     # Entry point
├── app.css                     # Tailwind entry + theme tokens
└── lib/
    ├── SetupScreen.svelte         # Quick start and editable preview
    ├── TableGrid.svelte, layout.ts # Shared preview and live seating geometry
    ├── LiveTable.svelte, GameMenu.svelte # Table controls and optional tools
    ├── PlayerEditor.svelte        # Shared setup and in-game presentation edits
    ├── library.svelte.ts          # Saved pods and profiles
    ├── actions.ts                 # Counter transactions and exact reversal
    ├── PlayerCounter.svelte       # A single player's tile: tap zones, badges, quick actions
    ├── SeatArt.svelte             # Local scenery, seat colours and optional card images
    ├── FullscreenButton.svelte    # Browser-controlled full-screen entry and exit
    ├── PlayerDetail.svelte        # Full per-player panel: rename, life, poison, commander damage
    ├── CommanderDamageRows.svelte # Shared damage and legacy allocation controls
    ├── Modal.svelte               # Native dialogs, focus and rotation
    ├── game.ts, numeric.ts        # Transitions, commander identity and counter limits
    ├── storage.ts, persistence.ts  # Versioned records and tab conflict handling
    ├── backup.ts, Restore.svelte  # Local exports, validation and restore review
    ├── platform.ts                # Browser capabilities and native shell detection
    ├── press.ts, wake-lock.ts      # Pointer and browser lifecycle ownership
    ├── ConfirmDialog.svelte       # Responsive reset and new-game confirmations
    ├── CommanderPicker.svelte     # Scryfall search + Partner/Background pairing UI
    ├── scryfall.ts                # Scryfall API client and partner-mode detection
    └── types.ts                   # Shared types, layouts, and the color palette
worker/sw.ts                    # Offline cache and navigation fallback, built as /sw.js
tools/                          # Local header server, header checks and icon rendering
public/
├── icons/                      # Favicon, install icons, and Apple touch icon
└── manifest.webmanifest        # PWA identity and standalone display metadata
```

## Built with

- [Svelte 5](https://svelte.dev/) — UI framework, using runes (`$state`, `$derived`)
- [Vite](https://vite.dev/) — dev server and build tool
- [Tailwind CSS 4](https://tailwindcss.com/) — styling
- [TypeScript](https://www.typescriptlang.org/) — throughout
- [Lucide](https://lucide.dev/) — consistent, accessible interface icons
- [Scryfall API](https://scryfall.com/docs/api) — commander search and card art, called directly from the client
- Web App Manifest and Service Worker — dependency-free installation and offline app-shell support

## Testing

The automated suite is deliberately network-independent: Scryfall responses are mocked and no live card API calls are made during routine verification.

```bash
npm test               # Unit, persistence, API-boundary, and security tests
npm run check          # TypeScript and Svelte diagnostics
npm run build          # Production bundle
npm run test:e2e       # Chromium and WebKit mobile workflows
npm run test:coverage  # V8 coverage report for core TypeScript modules
```

Install the browsers before the first end-to-end run:

```bash
npm run test:e2e:install
```

`npm run verify` runs unit tests, checks, a production build and the browser suite. Coverage is separate. CI runs the locked install, dependency audit, core V8 coverage thresholds, checks, build and browser tests. To reduce local load, use `npm test -- --maxWorkers=1`, `npm run test:coverage -- --maxWorkers=1` and `npm run test:e2e -- --workers=1` one at a time.

For local response-header checks, including CSP and Permissions Policy, use the loopback-only audit harness rather than assuming Vite serves `public/_headers`:

```bash
npm run build
node tools/local-header-server.ts # http://127.0.0.1:4175; Ctrl-C to stop
```

Pass another port as the first argument when needed. The harness serves `dist` with the current `public/_headers` rules; it supports only exact paths and trailing wildcards, not complete hosting-provider semantics. `npm test -- tests/local-headers.test.ts` checks actual loopback HTTP responses using local fixtures. Playwright uses the same local header server for the built app.

A deployed response-header check is separately opt-in:

```bash
node tools/check-deployed-headers.ts --url https://your-site-origin
```

Replace the example with the HTTPS origin you explicitly intend to contact. This sends four bounded HEAD requests, refuses redirects, and compares response headers with the current `public/_headers`; it does not deploy anything or prove browser enforcement. It is never run by routine tests, which inject mocked responses instead.

## Local data and backups

- The browser stores the active game under `mtg-life-counter` and the original setup under `forty-life-last-pod`. Opening another tab does not save. When a changed record is detected, the stale tab pauses. Review takeover loads the latest saved game after confirmation, discarding unsaved changes in **that tab**. New Game writes a versioned end marker instead of deleting the key. Use one active tab: storage comparisons are best effort, not atomic simultaneous writes.
- Version 3 reads version 2 games and pods, adding optional table preferences, tracked turns and custom counters. Earlier single-commander totals and tax slots migrate without guessing partner allocations. Old partner damage has no reliable split. An **!** on player details marks an unresolved amount. Allocate the exact total between slots in details or the damage menu. Until then it is preserved separately and excluded from lethal checks. Allocation clears Undo only for those damage totals. Reset and New Game also clear unresolved totals.
- When saving or clearing fails, the warning offers a retry. Keep the page open: changes may exist only in memory and an older game may return on reload. Unsupported, malformed or out-of-range games are not silently replaced. The stored record can be downloaded separately for manual review.
- **Saved pods** and **Save profile** use a separate local library (`forty-life-library`, up to 20 of each). These are setup templates, not ongoing scores. Only the names of optional counters travel with a profile. Reuse pod still refers to the original game-start configuration.
- **Game menu > Backups** exports a game snapshot; the download next to **Reuse pod** exports setup only. Your browser chooses the download location or prompts you. Files include names and art URLs, not images, Undo history, the saved library or unrelated browser storage.
- **Restore backup** accepts a versioned Forty Life JSON file up to 256 KiB, validates its contents locally and shows the roster before confirmation. A game restore replaces one game record and clears Undo. It does not replace saved profiles or pods. In setup, a pod file or the original setup bundled in a game file can instead populate the draft. It does not start a game. Raw diagnostic records are not importable. There is no clear-all command.

## Icons and native preparation

The card-and-heart mark lives in `public/icons/icon.svg`. With the Playwright Chromium binary installed, `node tools/render-icons.ts` rasterises the local file offline into regular, padded maskable and Apple touch PNGs. The maskable variant has a pixel-boundary regression check, not physical launcher certification.

The current deliverable is a web app and installable PWA. See [native packaging notes](docs/native.md) for the Android and iOS integration boundary and the checks still needed before a native release.

## Card data and artwork credits

Card names, pairing metadata, rules-text fields, and artwork URLs come from [Scryfall](https://scryfall.com/), requested directly by the browser. The primary search sends `is:commander` plus the entered text as Scryfall query syntax, with `unique=cards` and `order=name`; second-slot searches use metadata-specific filters or an exact-name lookup for Partner with. These are art-selection suggestions, not legality checks.

Artwork uses Scryfall's `art_crop` URL, from the card or its first face when applicable. Scryfall's [official image-size definitions](https://github.com/scryfall/api-types/blob/main/src/objects/Card/values/ImageSize.ts) describe this as an artwork-only crop. Its [official card-field definitions](https://github.com/scryfall/api-types/blob/main/src/objects/Card/CardFields.ts) document artist credit, illustration identity, image URLs, and a card-page source link. Credit and source metadata are not themselves a licence to reuse artwork.

The repository's **MIT licence covers its software, not Magic card artwork, card text, or third-party marks**. Forty Life is unofficial and is not approved or endorsed by Wizards of the Coast or Scryfall. Magic materials and artwork remain subject to their respective rights holders; consult the [Wizards Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy) rather than treating access through Scryfall as an MIT artwork grant.

## License

[MIT](LICENSE) © slicedearth (software only; see artwork rights above)
