# ADR-0014: Game review: the engine grades every move

- **Status:** Accepted
- **Date:** 2026-12-25
- **Context:** Builds on the replay viewer (ADR-0012) and hint mode (ADR-0009)

## Context

The replay viewer shows what happened in a game, but not what should have happened. Hasik's
selling point is an engine that searches like a chess program, and the worker can already score
every legal move of a position (hint mode, `worker/analyze.ts`). A review that grades each move
against the engine's choice turns a finished game into a lesson, and needs no server.

Two things had to be decided: how much to search, and how to turn scores into grades.

## Options considered

**Search budget**

1. A small budget (10,000 nodes per option) for speed.
2. The same budget as Hint (30,000 nodes per option).

Measured on the opening position and the one after A1, against 300,000 nodes as reference: both
budgets agree with the reference on which move is best, but individual scores move by up to 20
shells between budgets. 30,000 is closer to the reference, and a 40-move game still takes about
4.4 s on a 2-core 2.3 GHz Xeon.

**Grading**

1. By shells lost against the best move, with fixed limits (1, 4, 9 shells).
2. By winning chances lost, as chess sites do.

Option 1 was built first and rejected. Sungka is swingy: one relay can move 20 shells, and
estimates far from level run to ±40 and beyond. With shell limits, a game already decided was full
of "blunders" that changed nothing, and noise between budgets flipped grades.

## Decision

- **One analysis budget for Hint and review:** `ANALYSIS_SPEC = 'minimax:nodes=30000'`
  (`game/opponents.ts`). A hint during a game and the review afterwards always agree. Fixed nodes,
  so the same game always gets the same review (ADR-0002); an end-to-end test checks it.
- **Grade by winning chances given up** (`game/review.ts`, pure):
  - `winChance(score)` is 1 or 0 for a proven result, otherwise a logistic curve over the
    estimated margin: `1 / (1 + e^(−shells / 8))`. An 8-shell edge is about 73%.
  - The drop from the best move's chance to the played move's decides the grade: up to 5 points is
    good, up to 12 an inaccuracy (`?!`), up to 25 a mistake (`?`), more a blunder (`??`). A move
    that ties the top score is best.
  - Proven results fall out of the same rule. Letting a forced win go, or walking into a forced
    loss, is announced as such only when it cost more than 12 points.
- **Wording:** shells are still used to explain a move ("house 5 was better by about 4 shells"),
  capped at "more than 20 shells", because past that the estimate is not a believable margin.
- **Summary:** per player, best moves out of moves with a choice, counts per grade, and an
  accuracy figure: 100 minus the average winning chances given up. Forced moves are left out.
- **In the replay viewer** (`views/replay.ts`):
  - **Review** runs it in the bot worker, with a progress bar; marks appear in the move list as
    each move is graded. A finished review is kept in memory, so coming back doesn't redo it.
  - The status line gets a sentence about the move just shown.
  - The houses show the engine's score for every move available in the position on screen, gold
    for its choice (the same chips as Hint).
  - The chart gains a dashed line, the engine's forecast of the final margin, on one scale with
    the lead line, and a tick under each mistake and blunder.
  - **Next mistake** shows the position before a key move with the scores, pauses, then plays the
    move. The summary links to the costliest move.
- **Turns:** every sign flip uses the position's `toMove`. Nothing assumes the players alternate
  (extra turns), and a unit test reviews a game with extra turns in it.

## Consequences

- The 8-shell scale and the grade limits are chosen, not fitted. To calibrate: log the engine's
  estimate and the final result over arena games and fit the logistic; then revisit the limits.
- The review is only as good as a 30,000-node search. It agrees with deeper searches on the big
  swings, but close calls can differ, so the wording says "the engine preferred", not "the best
  move was".
- Cost: the lazily loaded replay page grows from 4.8 KB to about 7.7 KB gzipped. First load is
  unchanged in practice (34.9 KB).
- **Tests:** 24 unit tests (`test/review.test.ts`): winning chances, every grade limit, proven
  results, wording, the summary, the chart line, and a whole game reviewed with the real search,
  including failure paths. 3 end-to-end tests (`e2e/review.spec.ts`): review a game and tour its
  mistakes; the same game gets the same review, and coming back reuses it; labels and scrolling on
  a phone.
- Not done: reviewing during a game (that is what Hint is for), keeping reviews across reloads,
  and showing the engine's whole line for a better move.
