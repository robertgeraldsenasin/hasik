# ADR-0015: A visual language of its own: the lamplit table and the scorekeeper's papers

- **Status:** Accepted
- **Date:** 2026-12-25
- **Context:** The owner's review of the app: "it currently looks very AI coded". Builds on the
  board scene (ADR-0010); changes the chrome from ADR-0009, 0012, 0013 and 0014.

## Context

The board was distinctive, but everything around it was the kit that generated interfaces
converge on: the system font, translucent bordered cards with one radius, pill buttons, a blurred
dialog backdrop, a coloured stripe on the left of notes. Research on why generated interfaces look
alike points to one cause, unmade design decisions filled in with defaults, and one fix: make the
decisions, write them down, and draw them from the subject. The research, the audit and the full
specification are in [docs/design/visual-language.md](../design/visual-language.md).

## Options considered

1. **Polish the existing kit:** new accent colour, tighter spacing. Cheap, but it keeps every tell.
2. **Skeuomorphic wood and brass for all controls.** Fits the board, but heavy, and it competes
   with the board for attention.
3. **Two surfaces from the game's own world:** the dark floor holds the board and unboxed tools;
   everything read is manila scorebook paper, ruled in blue with a red margin, written in ink.

## Decision

Option 3.

- **Surfaces:** floor and paper, nothing else. No boxed controls on the floor; paper has square
  corners and one lamp shadow; nothing is translucent.
- **Type:** Alegreya and Alegreya Sans (SIL OFL), self-hosted in `public/fonts`, preloaded and
  precached. No runtime dependency is added.
- **Colour:** saffron is you, indigo is the bot, red is the pen. On paper, words are always ink.
- **Parts:** the scorebook (move numbers in the margin, annotations in italic, review marks in red
  pen), sheets for dialogs and pages, an ink stamp for the main action, underlined words for the
  rest, a highlighter and a pen circle for choices.
- **Motion** answers actions only: a line is written, a score ticks, a sheet is put down.
  `prefers-reduced-motion` turns it off.
- **Guard:** `apps/web/test/design.test.ts` fails the build on pills, glass, edge stripes, gradient
  text, uppercase labels, unlisted radii or a new typeface. `CLAUDE.md` points every future change
  at the visual language.

No markup or behaviour changed apart from two status strings that used middle dots, so all 25
existing end-to-end tests pass unchanged.

## Consequences

- The stylesheet was rewritten (same class names and layout rules). CSS is 7.7 KB gzipped, up from
  7.4 KB. Fonts add about 135 KB, cached after the first visit; the offline precache goes from
  about 200 KB to 340 KB.
- Text is drawn with `font-display: swap`, so a first visit on a slow connection shows fallback
  faces for a moment. The board redraws its numbers when the fonts arrive.
- Contrast: ink on manila is 10.1:1, fine print 5.2:1, red pen 4.8:1, shell cream on the floor
  15.3:1, muted text on the floor 8.6:1.
- The look depends on restraint. Section 7 of the visual language lists what is never done, and the
  test enforces most of it.
- Not done: a light theme, a display face drawn for Hasik, and Baybayin lettering for the brand.
