# ADR-0009: Retrograde endgame tablebase

- Status: Accepted
- Date: 2026-12-03

## Context

Milestone 2 starts with algorithm A7 in `docs/spec/04_ALGORITHMS.md`: perfect play
once few shells are left on the board. Search near the end of a Sungka game is
wasted work. The same small endgames come up again and again, and a heuristic
evaluation at the horizon can misjudge positions that are actually forced.

The spec's key insight holds: stores never change which moves are legal or what
they do. So the 14 house counts plus the side to move decide the rest of the game,
and one stored number per position is enough:

V = (shells the side to move will still bank) − (shells the opponent will still bank)

under perfect play, counting the end-of-game rule for shells left in houses. The
final margin from any position is then `(my store − their store) + V`.

## Options

1. **Probe-free deeper search.** No new code, but endgames stay expensive and
   horizon errors remain.
2. **Memoised search at run time** (a cache of solved endgames filled during play).
   Cheap to write, but results depend on what was searched before, which breaks
   "same position + limits = same move" (ADR-0002).
3. **Retrograde tablebase generated up front**, indexed by a perfect hash. Exact,
   deterministic, and the cost is paid once per process.

## Decision

Option 3, in a new package `packages/tablebase` (imports only `engine`; `bots`
imports it).

- **Indexing.** A layout with T shells is a composition of T into 14 parts. Its rank
  in the combinatorial number system (stars and bars) is a perfect hash onto
  `[0, C(T+13, 13))`. Layers are stored in ascending T, so a table for T ≤ N has
  `C(N+14, 14)` entries per side to move: 38,760 for N = 6 and 319,770 for N = 8,
  matching the spec. Values fit in an `Int8Array` (|V| ≤ T ≤ 12); −128 means UNKNOWN.
- **Generation.** Layers in ascending T. Every move is played by the engine's own
  `applyMove`, so the table cannot disagree with the rules. A move that banks shells
  lands in a smaller, already-solved layer. A move that banks nothing stays in the
  same layer, so each layer is solved by repeated passes. Whatever a pass cannot
  resolve is marked UNKNOWN, and search falls back to normal evaluation.
- **Probing.** Minimax probes before the transposition table at every non-root node.
  A hit returns `scoreFromMargin(store difference + V)`, the same scale as
  `terminalScore`, so a tablebase score and a searched one are interchangeable.
  If the root itself is in the table, depth 1 already gives perfect play and the
  search stops there (`SearchReport.perfect`).
- **Rules.** A table is only valid for the rules it was built with. Search refuses a
  table whose `rulesKey` differs from its own rules.
- **Opt-in.** Bot specs take `tb=N` (for example `minimax:nodes=10000,tb=8`).
  `getTablebase` builds each (N, rules) table once per process or Web Worker, and
  every bot there shares it. The default `minimax` spec is unchanged, so the
  committed round robin, the SPRT gate baseline and the opening book stay valid.
  Web level 5 (Hari) uses `tb=6`, as the spec's level table asks.

## Finding: same-layer cycles cannot happen

The spec warns that same-layer moves can form cycles and asks for a cycle cap.
Under every rule variant the engine supports, they can't, for this reason. A move
that banks nothing never dropped a shell in the mover's store. The store is the
only way off the mover's side when sowing forward, so every drop, and every
relay pickup, happened on the mover's own side, ahead of where it started. Such a
move therefore leaves the opponent's houses untouched and strictly moves the
mover's own shells toward their store. The sum of the shells' positions along each
player's side never decreases and goes up with every same-layer move, so no
position can repeat within a layer.

Under the default rules it is stronger still: a move that stays on your side either
ends in your store or captures, and the landing shell is captured too. So every
move banks at least one shell, and each layer is solved in a single pass. The pass
loop and UNKNOWN marker stay as a safety net. Tests check the claim for six
variants (`unknown = 0`) and force the UNKNOWN path with a pass cap of 1.

## Data

From `pnpm tablebase` (`results/tablebase.json`, shown in the README) on a 2-core
2.3 GHz Xeon: N = 6 generates in 0.07 s and N = 8 in 0.5 s, all positions solved.
Exact search on 40 random endgames with N + 4 shells needs 3.5× (N = 6) and 6.8×
(N = 8) fewer nodes with the table.

Strength at an equal node budget, `pnpm arena --pairs 200`, 200 openings with
colours swapped within each pair:

| Head                       | Base                  | W/D/L         | Elo per pair (95% CI) |
| -------------------------- | --------------------- | ------------- | --------------------- |
| `minimax:nodes=10000,tb=8` | `minimax:nodes=10000` | +197 =24 −179 | +16 (+7 to +25)       |
| `minimax:nodes=10000,tb=6` | `minimax:nodes=10000` | +194 =25 −181 | +11 (+4 to +19)       |

Most pairs are unaffected, because games are usually decided before 8 shells are
left on the board. When the table does come into play, it never lost a pair 0–2.

## Correctness checks

- Indexing is a bijection for every layout with up to 4 shells, and unranking
  inverts ranking.
- The table equals an independent brute-force solver on every position with up to
  4 shells and on random positions with 5–6. That solver plays every line out and
  scores the real final stores from A's fixed point of view, with no negation.
- "Tablebase value = full search": the score equals a minimax searched to the end
  of the game, and minimax's chosen move is one of the table's best moves.
- Probing inside a search never changes an exact result, only the node count.
- Golden numbers (counts and an FNV-1a checksum of the N = 6 table) are pinned
  like perft.

## Consequences

- Turning the table on by default for `minimax` is a playing-strength change, so
  it goes through the strength gate in its own PR with the `engine:gainer` label.
  Changes under `packages/tablebase/**` now trigger the gate as well.
- Any rule-engine change that alters play changes the table. The golden checksum
  test catches that.
- N = 10 (3.9 million entries) is supported but not yet measured. A committed
  binary table and TT reuse between moves are follow-ups.
- The web worker bundle grows by about 1.7 KB gzipped, because the registry
  references the generator.
