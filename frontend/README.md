# Doxx Yourself First — frontend

"See what a stalker sees — before you post."
Designed & engineered by **Mohamed Elhadad** · Network & Cloud Security · 2026.

React 18 + TypeScript + Vite, Amplify Libraries v6 (`aws-amplify`, `@aws-amplify/ui-react`) for Cognito auth.
The API contract lives in `../CONTRACT.md`.

## Commands
```bash
npm install
npm run build        # production → dist/   (type-checks first)
npm run build:mock   # screenshot/demo build → dist-mock/ (VITE_MOCK=1)
npm run dev          # dev server; proxies /api → 127.0.0.1:3000 (needs public/config.json)
npm run dev:mock     # dev server with fake data, no AWS
```

## v2 features
| Feature | Where |
|---|---|
| Zero-upload (local-only) check | `#/local` (public, works signed-out and offline) and the "Local-only" switch on `#/scan`. `src/lib/localScan.ts`, `src/components/LocalScan.tsx`. `exifr` is lazy-loaded; the clean copy is a canvas re-encode (`createImageBitmap({imageOrientation:'from-image'})`) that drops all metadata; the clean file is re-parsed to prove it. "0 bytes uploaded" is shown together with a live count of fetch/XHR/beacon requests (Resource Timing). |
| Printable report | `#/dossier/:scanId/report` (lazy chunk), light `@media print` stylesheet, "Save as PDF" = `window.print()`. Uses the safe image only; GPS coordinates are withheld unless the checkbox is ticked. |
| GPS map | `src/components/GpsMap.tsx` + lazy `mapLoader.ts` (maplibre-gl, CSS and worker in one on-demand chunk). Style: `https://maps.geo.${mapRegion||region}.amazonaws.com/v2/styles/Standard/descriptor?key=${mapApiKey}&color-scheme=Dark`. Map and coordinates are shown only to a signed-in user; otherwise, with no `mapApiKey`, on WebGL/style failure, or in local mode until the user clicks "Show on map" (tile requests reveal the area to the map service), a styled coordinates card is used. |
| Fix-it mode / geo clues / model badge | `FixItPanel`, `GeoClues`, `ModelBadge` in the dossier. Checkbox state is stored in `localStorage` key `dyf:fixit:<scanId>` (wrapped in try/catch). All v2 API fields are optional. |
| Correlation | History page: select 2-5 analyzed scans, "Correlate" → `POST /api/correlate`; errors (400/404/429) render through `ErrorPanel`. |
| PWA | `public/manifest.webmanifest`, `public/sw.js`, `public/offline.html`, `public/icons/*`; registration in `src/pwa.ts` (production only, never in mock/dev). |

New runtime config keys (optional): `mapApiKey`, `mapRegion` in `/config.json`.

## Motion design
All motion is CSS transform/opacity or a single `requestAnimationFrame` clock (`src/lib/motion.ts`, `runClock`). The clock clamps frame gaps, so a hidden tab pauses instead of fast-forwarding, and `html.is-hidden` pauses every CSS animation. **No sound anywhere.** Every effect has a `prefers-reduced-motion` twin (no motion, instant final state) and the AA work is unchanged (44 px targets, focus ring, names/roles).

| Item | Where | Notes |
|---|---|---|
| Scan sequence | `components/ScanSequence.tsx` (lazy), `styles/sequence.css` | *Analyzing view:* scanner line + step ticker EXIF, OCR, PII, BLUR, AI (`StepTicker`). The API returns the result at the end (no progress events), so steps advance on a clock but the last step stays "in progress" until `analyze()` resolves; only then do all steps complete and the dossier opens. *Dossier first reveal* (`RevealOverlay`, plays once after an analysis via `markReveal`, and on "Replay scan"): the line sweeps the photo, boxes pop in as it passes (cyan, snapping to severity colour), per-source chips (`SourceChips`) light up, flagged regions blur live (crossfade original to the safe copy; mock mode fakes it with `backdrop-filter` on the boxes; `#/dossier/:id?fx=safe` forces the crossfade path in mock), then the overlay fades. "Skip animation" button. |
| Risk gauge | `components/RiskGauge.tsx` | Count-up with easing, arc, colour (green, amber, orange, red) and level label follow one clock; CRITICAL shakes once and glows. `hold` keeps it at 0 during the reveal; `animate={false}` for the printable report. |
| Attacker's View terminal | `components/AttackerTerminal.tsx` (lazy), `styles/terminal.css` | Headline and each inference type line by line with a caret (about 6 s at most). Click, any key while focused, Esc or the Skip button shows everything. The typed text is `aria-hidden`; a full semantic list stays in the DOM for assistive tech. Starts when scrolled into view. |
| Before/after | `components/CompareSlider.tsx`, `components/BurnFx.tsx` (lazy) | Intro sweep on first view (cancelled by any input; the slider keeps `role="slider"` and all keys). "Burn original": confirmation dialog first, then a scorch and shred effect on the original preview (about 2 s), and only then the unchanged `DELETE /scans/:id/original`. On error the preview is restored and the dialog reopens with the message. |
| Correlation graph | `components/CorrelationGraph.tsx` (lazy), `styles/graph.css` | SVG, ring layout computed in code (no force library). Photos are thumbnail nodes (safe copy; icon fallback) with severity rings; link hubs come from the `links` object (same device, ~1 km clusters, time span, shared categories) and animate in as drawn lines. Which photos a link joins is checked against each photo's own metadata (via the existing `GET /scans/:id`, one per selected photo); if it cannot be determined a link is only drawn to all photos when the response says it covers them all. A text list of the same relations follows the graphic. |
| Landing hook | `components/HeroCycle.tsx`, `pages/Landing.tsx` | A fictional scene cycles through six "what a stranger can learn" findings (typed, with Pause and Next). Drop-zone pulses when a file is dragged anywhere over the window and reacts (scale, glow, border) when over it; a drop opens `#/local` (no upload). Same behaviour on the scan page drop-zone (`useDropZone`). |
| Polish | `styles.css` ("v3" block), `router.ts`, `App.tsx` | Staggered entrances (`.stag`), route transitions via the View Transitions API (CSS `.page` entrance as fallback), button micro-interactions, skeleton shimmers. |

Heavy parts are separate lazy chunks (ScanSequence, AttackerTerminal, CorrelationGraph, BurnFx) with their own CSS. `python3 scripts/screenshots_v3.py` (against `dist-mock` served by `serve_csp.py`) writes `docs/images/ui-v3-*.png|gif` and asserts reduced-motion, keyboard and console-error behaviour.

## Service worker and share target
* `sw.js` (scope `/`) caches only the static shell: hashed `/assets/*` (cache-first, JS/CSS from `asset-manifest.json` are precached except the large map chunks), icons, manifest, `offline.html`. HTML navigations are network-first (so a deploy is seen immediately) with the cached shell as offline fallback.
* Never cached: `/api/*`, `/config.json`, any cross-origin request (S3, Cognito, Amazon Location, fonts), any URL with `X-Amz-*` query params, and `/share-target`.
* A build id is stamped into `sw.js` at build time (`vite.config.ts`) so every release updates the worker. Serve `sw.js`, `index.html`, `manifest.webmanifest` and `asset-manifest.json` with `Cache-Control: no-cache` (nginx `location /` already does).
* Offline: if `/config.json` cannot be fetched and the browser is offline, the app renders `OfflineApp` with the local-only checker.
* Web Share Target: manifest `share_target` POSTs multipart `photo` to `/share-target`; the service worker intercepts it, stores the image in Cache Storage (`dyf-share-v1`), redirects (303) to `/#/scan?shared=1`, and the scan page offers "Full scan" / "Check locally" / "Discard", deleting the cached copy as soon as it is read (and after 10 min / on SW activation).
  **Limitations:** (1) it only works while the service worker is active and controlling the page (installed PWA, Chromium/Android; iOS Safari and desktop Firefox do not support Web Share Target). (2) If the POST ever reaches the network (SW not yet active, hard reload, SW disabled) it hits CloudFront and nginx, which reject it (CloudFront allowed methods are GET/HEAD by default; nginx `client_max_body_size` is 16k), and the user sees an error page. Do not widen those limits; the SW design avoids the need. (3) Photos over a few tens of MB depend on browser Cache Storage quota. (4) Signed-out users are asked to sign in after sharing; the file waits in Cache Storage (max 10 min) until the scan page opens.
* nginx must serve `.webmanifest` as `application/manifest+json` (stock `mime.types` on recent nginx does) and `sw.js` as JavaScript.

## Required response headers / CSP additions
Add to the CloudFront CSP: `connect-src ... https://maps.geo.us-east-1.amazonaws.com`, `img-src ... https://maps.geo.us-east-1.amazonaws.com`, `worker-src 'self'`, `manifest-src 'self'`. MapLibre's worker is a same-origin file (`/assets/maplibre-gl-worker-*.mjs`), so no `blob:` workers, `unsafe-eval` or extra script hosts are needed. `blob:` in `img-src` (already present) is used by the local preview/clean copy. Fonts stay on Google Fonts as before. The `Permissions-Policy` is unchanged (no camera/geolocation APIs are used). Test locally with `python3 scripts/serve_csp.py dist-mock 4173`, which serves with the production CSP plus these additions.

## Accessibility (target WCAG 2.1 AA) - what was checked
* Skip link (visible on focus, 44 px), landmarks (`banner`, `nav`, single `main`, `contentinfo`), one `h1` per page, route changes move focus to `<main>` and update `document.title`.
* Focus: 3 px high-contrast `:focus-visible` ring on every control, including the slider, switch, checkboxes and map canvas.
* Labels/ARIA: every input/button has an accessible name (verified by script on landing, scan, local, history, dossier, report); the local switch is `role="switch"`; progress bars use `role="progressbar"`; map and pins have text alternatives plus the coordinates as text.
* Live regions: scan stage changes (`role="status"`, polite; the cosmetic typing line is `aria-hidden`), analysis result summary on the dossier, correlation selection counter, "Safe to post?" verdict, local "0 bytes uploaded".
* Contrast measured: body/muted greys 6.9:1 to 15.5:1 on the dark panels; fixed `.sevcount` zero counts (was 1.5:1) and control borders (now `--ctl`, >= 3:1, WCAG 1.4.11).
* `CompareSlider` is a real `role="slider"` (arrows, Shift+arrows, PageUp/Down, Home/End, pointer drag) with `aria-valuenow`/`aria-valuetext`.
* `prefers-reduced-motion`: ticker, terminal typing, gauge, sweep, map pulse, radar and blink animations are disabled (CSS + `useReducedMotion`). The ticker also has a Pause button and pauses on hover/focus (WCAG 2.2.2).
* Touch targets >= 44 px for buttons, nav links, checkboxes, switch (image overlay boxes excluded). Alt text on all images; report image alt states how many regions are blurred.
* Not covered by automated tooling here: screen-reader walkthrough (NVDA/VoiceOver) and Amplify Authenticator internals.

## Runtime config
Nothing environment-specific is baked into the build. At startup the app fetches `/config.json`
(served by nginx, generated at deploy time — see `config.example.json`), calls
`Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId, loginWith: { email: true } } } })`
and only then renders. `apiBase` defaults to `/api`.

## Deploy
Copy `dist/*` to `/var/www/dyf` and write `/var/www/dyf/config.json`. nginx should fall back to
`index.html` (routing is hash-based, e.g. `/#/dossier/<scanId>`). Serve `config.json` with `Cache-Control: no-store`
and `assets/*` with a long immutable cache.

## Routes
`#/` landing · `#/signin` · `#/scan` upload · `#/dossier/:scanId` · `#/history` · `#/admin` (nav link only for
`isAdmin`, but the page always calls `/api/admin/stats` and renders a 403 as "ACCESS DENIED" with the status and API message).

## Upload flow
Validate type (jpeg/png/webp) and size (≤ 10 MB) → `POST /api/uploads` → multipart POST to S3 with every returned
field then `file` last (expects 204) → `POST /api/scans/:id/analyze` → dossier.
**The S3 bucket needs a CORS rule allowing `POST` from the CloudFront origin.**

## Mock mode
`VITE_MOCK=1` skips `/config.json`, signs in a fake admin and serves fake data from `src/mock/`. It is a dynamic import
behind a build-time constant, so it is removed from `dist/` (`grep -r analyst@demo.local dist` → nothing).
Mock-only routes: `#/history?corr=429|404|400` (correlation errors), `#/admin?denied=1` (simulated 403), `#/signin-preview` (themed Authenticator), `#/scan?hold=1` (analysis never finishes).

## Screenshots
`python3 scripts/screenshots_v2.py` (needs `python3 scripts/serve_csp.py dist-mock 4173`) writes `docs/images/ui-v2-*.png` and reports console errors.

```bash
(cd dist-mock && python3 -m http.server 4173) &
python3 scripts/screenshots.py     # writes ../docs/images/ui-*.png
```
