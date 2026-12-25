# Hasik's visual language

How Hasik looks, why, and the rules that keep it that way. Written in December 2026 after the owner
said the app "looks very AI coded". Decision record: [ADR-0015](../decisions/ADR-0015-visual-language.md).
A unit test (`apps/web/test/design.test.ts`) enforces the rules marked **(tested)**.

## 1. What "AI-coded" looks like, and why

Research first, because the fix depends on the cause.

**The cause is defaults, not AI as such.** A model asked for an interface with no direction returns
the most common interface in its training data: tutorials, starter templates and component
libraries. Several write-ups reach the same conclusion from different angles:
[Alan West](https://dev.to/alanwest/how-to-fix-the-ai-generated-look-in-your-frontend-1ahh),
[Joshua Snoddy](https://www.joshuasnoddy.com/blog/why-ai-websites-look-the-same/),
[UI Archives](https://uiarchives.com/blog/why-ai-generated-websites-look-the-same). The last one
puts it best: the generic look is what unmade decisions look like.

**The tells, collected from those sources and from
[Sikora](https://sikora.software/blog/ai-website-design),
[uilift](https://uilift.ai/guides/why-vibe-coded-apps-look-the-same/),
[pagecrit](https://pagecrit.com/blog/vibe-coded-website-looks-generic) and
[vibemole](https://vibemole.com/resources/avoid-vibecoded-app-design):**

- Purple-to-indigo gradients, gradient text on headings.
- Inter, Geist or the system font at default sizes, with little difference between heading, label
  and body.
- Everything in identical rounded cards: one radius, one soft grey shadow, equal weight.
- Glass effects, glows, translucent panels with hairline borders.
- A thin coloured stripe down the left edge of a box, to make it look "designed".
- Pill badges and eyebrow labels over every heading; uppercase tracked-out kickers.
- Emoji or generic icons doing the job an identity should do.
- Dark mode chosen because it hides weak structure.
- Fade-and-slide-up on every section, hover effects on every card.

**The fix, on which the sources also agree:** make the decisions yourself, before any screen is
built. Write down the type, colour, spacing and motion rules and what you never do; draw them from
the subject, not from other interfaces; and build every screen from the same few parts.

**On "dynamic".** Game-feel writing ("juice") says the same thing about motion: it should echo what
the player just did, use easing instead of linear movement, and never be sprinkled on at random
([GameAnalytics](https://www.gameanalytics.com/blog/squeezing-more-juice-out-of-your-game-design),
[Game Developer](https://www.gamedeveloper.com/design/3-game-juice-techniques-from-slime-road):
"nothing appears out of nowhere"). So Hasik is dynamic where a hand does something, and still
everywhere else.

## 2. Audit: where Hasik had the tells

The board itself (2.5D carved wood, shells, banig, lamplight; ADR-0010) was never the problem. The
chrome around it was a stock dark-mode kit.

| Tell                                         | Where it was                                         | What replaced it                                                    |
| -------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------- |
| System font everywhere                       | All UI text                                          | Alegreya and Alegreya Sans, self-hosted                             |
| Translucent bordered cards, one 14 px radius | Side panel, dialogs, pages, opponent list            | Manila paper sheets with square corners                             |
| Pill buttons with hairline borders           | Dock, dialogs, toggles, tags, install button         | Unboxed tools on the floor; ink stamp and underlined words on paper |
| Coloured left-edge stripe                    | Tutorial card, review note                           | A slip of paper; a red-pen mark before the sentence                 |
| Pill badges                                  | Move annotations, preview tags, toasts, chart labels | Italic annotations in ink; plain words                              |
| Glass blur                                   | Dialog backdrop, phone tab bar                       | Solid colour                                                        |
| Translucent tinted circles with thin rings   | Player emblems                                       | Solid discs in the player's colour                                  |
| Centred narrow card pages                    | Leaderboard, How it works, result                    | Left-aligned sheets set down off-centre                             |
| Middle-dot meta strings                      | Replay summary and status                            | Commas                                                              |

## 3. The idea

A sungkaan on a banig, at night, under one lamp, and beside it **the scorekeeper's papers**.
Manila paper is named for Manila hemp and is what Filipino students write and draw on; a ruled
notebook with a red margin is where a household keeps its lists. Hasik is also an analysis tool in
the tradition of chess scorebooks, with red-pen marks on the moves. The two meet in one object: a
ruled manila scorebook.

So there are two surfaces, and only two.

|         | The floor                             | Paper                                                                                    |
| ------- | ------------------------------------- | ---------------------------------------------------------------------------------------- |
| Holds   | Board, seats, status, tools, timeline | Everything you read: moves, review, rules, new game, result, leaderboard, about, notices |
| Colour  | `--night` #1a110a                     | `--manila` #dcc28f                                                                       |
| Text    | `--text` #f4e8d0 (shell cream)        | `--ink` #24170d; fine print `--ink-soft` #594530                                         |
| Lines   | none                                  | `--rule`, notebook blue; one red margin on the scorebook                                 |
| Corners | none (nothing is boxed)               | 2 px                                                                                     |
| Shadow  | none                                  | one lamp shadow, `--paper-shadow`                                                        |

Colour carries meaning and nothing else: saffron `--you` #f2b33d is you, indigo `--bot` #93a9ff is
the bot, red `--pula` #9a1a14 is the pen (review marks, warnings, the margin, rule sketches). On
paper, words are always ink; the players' colours appear only as dots, bars and discs.

## 4. Type

- **Alegreya** (Juan Pablo del Peral, Huerta Tipográfica; SIL OFL): headings, scores, the status
  line and all text on paper. A calligraphic book face with a lively rhythm, which suits a game
  whose name means "to sow". Variable, weights 400 to 900, roman and italic.
- **Alegreya Sans** (same designer; SIL OFL): tools, navigation, labels and fine print. 400 and 700.
- Scale: 2.6 / 2 / 1.5 / 1.3 rem headings; 1.22 rem status; 1.04 to 1.08 rem paper text; 0.86 rem
  fine print. The root is 17 px because Alegreya Sans runs small.
- Italic is for Tagalog glosses, annotations and the narrator's asides. Weight 900 is for the brand,
  page titles, result words and scores.
- Numerals are lining and tabular wherever they change or line up.
- No uppercase labels **(tested)**. No monospace except real code.
- Files live in `apps/web/public/fonts` with their licences, are preloaded, and are precached for
  offline play (about 135 KB).

## 5. Parts

- **Tool** (`.tool`, on the floor): icon and word, no box. Hover underlines the word. The one main
  action is a solid saffron block.
- **Button** (`.btn`, on paper): the main action is an ink stamp; every other action is an
  underlined word, highlighted on hover.
- **Scorebook** (`.rail`): ruled lines under each move, the move number in the red margin, a dot in
  the mover's colour, annotations in italic. The newest line is written in.
- **Sheet** (`.dialog`, `.prose`, `.coach`, `.app-notice`): plain manila, tables ruled in blue.
- **Choice**: the chosen opponent's name is run over with a highlighter; the chosen side is circled
  in pen; strength is counted in shells.
- **Call** (`.toast`): small ones are slips of paper; big ones (Tuloy!, Kain!) are just the word, in
  the player's colour, over the board.
- **Review mark**: `?!`, `?`, `??` in red pen, never a coloured chip.

## 6. Motion

Motion answers an action. Nothing moves by itself to decorate.

| When                    | What moves                                             | How                      |
| ----------------------- | ------------------------------------------------------ | ------------------------ |
| A move is sown          | Shells, hand (board scene, ADR-0010)                   | Budgeted per move        |
| A move is recorded      | The new line in the scorebook is written left to right | 320 ms                   |
| Shells are banked       | The score ticks up like a counter wheel                | 300 ms                   |
| A sheet or slip appears | It is put down: drops 18 px and straightens from 1.4°  | 260 ms, slight overshoot |
| An opponent is chosen   | The highlighter runs across the name                   | 220 ms                   |
| A button is pressed     | It goes down 1 px                                      | instant                  |

`prefers-reduced-motion` turns all of it off **(tested)**.

## 7. What we never do

Each of these is a default, not a decision. Most are tested.

1. Pills: `border-radius: 999px` or anything near it on a rectangle. **(tested)** Radii are 0, 2 px
   or 3 px; 50% only on things that are round.
2. Glass: `backdrop-filter`, translucent panels. **(tested)**
3. A coloured stripe down one edge of a box. **(tested)**
4. Gradient text. **(tested)** Gradients are for light (lamplight, the highlighter, the margin
   line), never for decoration.
5. Uppercase labels and eyebrows above headings. **(tested)**
6. A third surface. If it is read, it is paper; otherwise it sits on the floor unboxed.
7. A fourth colour with no meaning.
8. A new typeface. **(tested)**
9. Middle dots, arrows or em dashes to glue UI text together. Write a sentence.
10. Motion that isn't a response.

## 8. Adding a screen

Decide which surface each thing is on. Reuse the parts above. Write the words first, as plain
sentences. Then run `pnpm --filter @hasik/web test` and look at it on a phone, held both ways.
