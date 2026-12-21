# ADR-0012: Replays, an offline installable app, and a layout for every screen

- **Status:** Accepted
- **Date:** 2026-12-18
- **Context:** Player-experience update after the 2.5D redesign (ADR-0010)

## Context

Three gaps were left after ADR-0010:

1. **No way to look back at a game.** The result screen showed the score and three stats.
   Nobody could watch the game again, see where it turned, or show it to a friend.
2. **The app needed the network.** Without a connection the page didn't load, even though the
   bots run entirely in the browser.
3. **Layouts broke on real devices.** An audit with Playwright on six viewports found:
   - The board's lamplight (`.arena::before`, `inset: -40px -15% 0`) made every touch screen lay
     the page out wider than the screen: 436 px on a 390 px phone, 907 px on an 820 px tablet.
     Mobile browsers then zoom out, so everything got smaller, house buttons included.
   - On a phone held sideways (844 × 390) the header took a third of the height and the board ran
     off the bottom; the controls were two screens down.
   - On a phone held upright the board was sized by a fixed `innerHeight − 330`, so Hint and New
     game sat below the fold.

There is still no server (ADR-0006), so anything here must work as static files.

## Options considered

**Sharing a replay**

1. A server that stores games and hands out ids. Needs the M2 server.
2. The game in the URL: moves packed into a short code after `#/replay/`.
3. Export a file and send it. Works, but much harder to open on a phone than a link.

**Offline**

1. Hand-written service worker. Small, but cache versioning and clean-up are easy to get wrong.
2. `vite-plugin-pwa` (Workbox `generateSW`): the precache list comes from the build itself, so a
   new file can never be forgotten.

**Layout**

1. More breakpoints with fixed board heights per device class.
2. Measure: give the board whatever height the rest of the page leaves free, and move the
   controls beside the board when the screen is short and wide.

## Decision

Option 2 in all three cases.

### Replay links (`game/replay-code.ts`)

- The code is `1` (version), one character for the opponent, `0`/`1` for the human's side, then the
  moves. Each move is stored as the house within the mover's row (0–6), two moves per URL-safe
  character (7 × 7 = 49 values). An odd last move uses values 49–55.
- A full game is 35–50 characters, for example `#/replay/1C0gHjEBfLiNgaKsqUgTIGU` for 40 moves.
- `REPLAY_OPPONENTS` fixes the opponent order and is append-only, so old links keep naming the
  same bot.
- Links come from strangers. `decodeReplay` rejects bad versions, characters, lengths, moves after
  the end, and an odd-move marker that isn't last. It replays every move through the engine, so an
  edited link can only ever show a legal game.

### Replay viewer (`views/replay.ts`, `game/replay-model.ts`)

- `#/replay` shows the last game finished on this device (new `hasik:last` key, validated like
  the saved game in ADR-0009). `#/replay/<code>` shows a shared one.
- The viewer reuses the animated board. Next animates one move, and each tap advances exactly one
  move. Back, the slider and the move list jump straight to a position. Play runs through the
  game. Animation tokens cancel cleanly, as on the play page.
- A lead chart behind the slider plots the human's store minus the opponent's after every move.
  Dashed ticks mark where the lead changed hands. Stores only, so the line doesn't jump when the
  houses are counted at the end.
- Entry points: **Watch replay** and **Share replay** on the result screen, a "Last game" line in
  the match panel, a Replay tab in the navigation, and an app shortcut.
- Keyboard: ← → step, Home/End jump, Space plays and pauses.

### Offline, installable app (`pwa.ts`, `vite.config.ts`)

- The service worker precaches the whole build: 22 files, about 190 KB, the bot worker and the
  lazily loaded pages included. A game against any bot works with the network off, and an
  end-to-end test checks that.
- The leaderboard data is fetched network-first, so it is fresh online and cached offline.
- `registerType: 'prompt'`: a new version shows a bar with Reload and never reloads by itself in
  the middle of a move.
- A web app manifest (name, standalone display, theme colours, any and maskable icons, shortcuts
  to Play, Learn and Replay) plus Apple touch-icon meta. An **Install app** button appears only
  when the browser offers installation.
- Icons are drawn as SVG (`public/icons/*.svg`) and rendered by `scripts/gen-icons.mjs`.
- `workbox-window` becomes the web app's only external runtime dependency (about 2 KB gzipped,
  loaded on its own). The boundary check lists it explicitly.

### Lazy pages and device features

- `main.ts` loads Leaderboard, How it works and Replay with `import()` on first visit. Play stays in
  the first bundle because it is the landing page. If a chunk fails to load, the page says so and
  offers Try again.
- `ui/device.ts`:
  - Haptics on captures, your extra turns and the end of a game. They follow the Sound switch, and
    on Safari, which has no Vibration API, they do nothing. (Changed by ADR-0013: vibration now
    has its own switch.)
  - A screen wake lock while a game is in progress, retaken when the tab becomes visible again.
  - The system share sheet on touch devices, the clipboard elsewhere.
- Each feature quietly does nothing where a browser lacks it.

### Every screen (`board/fit.ts`, `styles.css`)

- `html, body { overflow-x: clip }`: decorations may spill past the edge, and the page never
  scrolls sideways.
- `fitBoard` sizes the board from measured free height: the viewport minus the header, the bottom
  navigation and everything stacked with the board. Floors of 340 px (portrait) and 170 px
  (landscape) keep the pits big enough to tap; below that the page scrolls instead.
- Phones (≤ 640 px wide) get a bottom tab bar with icons, within thumb reach and clear of the iPhone
  home indicator (`env(safe-area-inset-*)`, `viewport-fit=cover`), and a one-line header.
- Short landscape screens (height ≤ 540 px, width ≥ 600 px) put the seats, status and controls
  beside the board (`--board-side: 1`) and use a one-row header.

## Consequences

- **Measured on the CI build:**
  - First-load JavaScript is 34.1 KB gzipped, up from 32.9 KB.
  - Replay (4.8 KB), the service-worker helper (2.3 KB), About (1.9 KB) and Leaderboard (1.2 KB)
    load only when needed.
  - CSS is 6.3 KB gzipped, up from 5.0 KB.
- **On every tested viewport** (390 × 844, 360 × 640, 844 × 390, 820 × 1180, 1180 × 820,
  1440 × 900):
  - Nothing scrolls sideways, and the page lays out at the screen's real width.
  - On phones, tablets and phones held sideways, New game stays above the tab bar.
- **Saved data:** saved games, records and settings keep their format. One key is added
  (`hasik:last`).
- **Tests:**
  - 16 unit tests (`test/replay.test.ts`): link round trips, tampered links, the replay model,
    the last game, board fitting.
  - 7 end-to-end tests (`e2e/replay-pwa.spec.ts`): play a game, then watch, step and share it, and
    open the link on a fresh device; a broken link; offline play after install; layouts on four
    device sizes.
- **Deploys:** a service worker means a deploy reaches players on their next visit after they press
  Reload. A broken deploy can be fixed by deploying again; `cleanupOutdatedCaches` removes old
  precaches.
- **Not done:** a library of more than one past game, exporting games as files, and opening a shared
  replay inside an installed app on iOS, which opens links in Safari.
