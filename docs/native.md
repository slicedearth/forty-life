# Native packaging notes

Forty Life is currently a Vite web app, not a signed Android or iOS build. There is no native dependency or distribution configuration in this checkout.

## Packaging boundary

- Keep the Svelte app as the shared UI. A future Capacitor host should bundle the output of `npm run build` from `dist/`, not point a WebView at a remote site. Choose the application ID, signing owner and release channels before generating native projects.
- The web entry point skips the service worker only when the host reports an actual native platform. A packaged build should use its shipped assets offline and update those assets together through the host. Browser and installed PWA builds retain the release-aware cache.
- `src/lib/platform.ts` owns optional vibration, screen lock, file reads and downloads. Adapt those methods to the native host if WebView support is missing. File selection must still go through bounded parsing, preview and explicit confirmation. A native share sheet must be user initiated.
- Browser storage and a new app's sandbox are separate. Do not assume existing PWA games will appear in a native app or delete browser data. Offer the same user-controlled file transfer. Never include logs, analytics or unrelated device data in a transfer.
- Keep offline play independent of external calls. Scryfall is optional. Use the same network and art URL constraints; do not enable arbitrary remote navigation in the app shell.

## Before distribution

Verify a clean install and upgrade on real Android and iOS devices. Exercise cold offline launch, suspend during a hold, resume, screen lock denial, safe areas, virtual keyboard, orientations, system text enlargement, assistive input, Android Back for stacked dialogs, launcher masking, backup cancellation, denied file access, and an interrupted restore. Confirm local saves survive host upgrades. Check privacy disclosures, third-party artwork rights, native signing and store requirements separately before submission.
