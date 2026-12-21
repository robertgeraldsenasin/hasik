# ADR-0013: Play comforts: undoable new game, one-tap sowing, a vibration switch

- **Status:** Accepted
- **Date:** 2026-12-21
- **Context:** Quality-of-life pass after ADR-0012. Changes one decision from it: haptics no longer
  follow the Sound switch.

## Context

A walkthrough of the play page on a phone and a desktop found four sources of friction.

1. **One mis-tap could throw a game away.** New game → Start game ended a game in progress with no
   warning and no way back.
2. **Phone controls were bare icons.** Below 420 px wide the dock showed a bulb, an arrow, a double
   arrow, a cube, a speaker and a book, with no words.
3. **Aim-then-sow could not be turned off.** On touch screens the first tap shows where a move ends
   and the second one sows (ADR-0010). That is right for learning but slow for practised players.
4. **Vibration had no switch of its own.** It followed Sound (ADR-0012), so you couldn't play with
   sound on and buzzing off, or the reverse.

Two small layout bugs were found on the way:

- The notice bar shared with "A new version is ready" was centred with `left: 50%` plus a
  translate, so it could shrink to half the screen and wrap one word per line.
- Closing the New game dialog returned focus to the New game button, and the browser scrolled to
  it, leaving the fresh board half off screen on a phone.

## Decision

- **Undo instead of a confirm.** When a game is in progress, the New game dialog says it will end
  that game and how many moves in it is. After Start game, a bar offers **Undo** for 9 seconds and
  restores the game exactly: moves, seed, side, opponent and the assisted flag. It also survives a
  reload, because it is saved like any game in progress. Making a move in the new game withdraws
  the offer. An undo is preferred to an "Are you sure?" because it costs nothing when the click was
  meant.
- **Labels under the phone controls.** Below 420 px the dock becomes a six-column grid, each icon
  with a small label, and New game runs full width beneath.
- **Options in the New game dialog,** saved with the other settings and applied as soon as they
  change, even if the dialog is then cancelled:
  - _Sow with one tap_ (default off): touch sows on the first tap. Shown only on touch screens
    (`(hover: hover) and (pointer: fine)` hides it).
  - _Vibration_ (default on): its own switch, independent of Sound. Hidden where the browser has no
    Vibration API.
- **Rematch, swap sides** on the result screen, next to Rematch.
- **Notice bar** centred with auto margins and `width: fit-content`. The helper moved from `pwa.ts`
  to `ui/notice.ts` so the play page can use it.
- **After starting or restoring a game from the dialog,** the page scrolls back to the board.

## Consequences

- Settings gain `oneTap` and `haptics`. Settings saved before them load with the defaults, and
  anything but `true`/`false` is replaced (unit-tested).
- **Tests:**
  - 7 end-to-end tests (`e2e/qol.spec.ts`): undo a new game, also after a reload; no warning when
    nothing is at stake; swap-sides rematch; labels on a phone; one-tap off by default, then on;
    one-tap hidden with a mouse; the undo bar is readable and the board is on screen.
  - 1 unit test for the new settings.
- No engine, bot or rules change.
