# Hasik

**Play Sungka, the Filipino mancala, against AI that searches like a chess engine.**

[Play now](https://robertgeraldsenasin.github.io/hasik/) · [Architecture](docs/ARCHITECTURE.md) · [How it was built](docs/guide/02-how-it-was-built.md) · [Design decisions](docs/decisions/) · [All docs](docs/README.md)

[![ci](https://github.com/robertgeraldsenasin/hasik/actions/workflows/ci.yml/badge.svg)](https://github.com/robertgeraldsenasin/hasik/actions/workflows/ci.yml)
[![deploy](https://github.com/robertgeraldsenasin/hasik/actions/workflows/deploy.yml/badge.svg)](https://github.com/robertgeraldsenasin/hasik/actions/workflows/deploy.yml)
[![strength gate](https://img.shields.io/badge/strength%20gate-SPRT-6e3b1a)](docs/decisions/ADR-0005-sprt-strength-gate.md)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

*Hasik* is Tagalog for "to sow", the one move in Sungka.

## What's inside

- **Engine:** configurable Sungka rules (every regional difference is a flag), perft-verified move generation, incremental Zobrist hashing, zero dependencies, no I/O. It runs the same in the browser, in Node and in CI.
- **AI:** negamax alpha-beta with iterative deepening, a two-tier transposition table, move ordering (TT move, extra turns, captures, killers, history) and an extra-turn extension; plus Monte Carlo Tree Search (UCT) as a second, independent AI.
- **Endgame tablebase:** every position with up to 8 shells on the board solved by retrograde analysis (639,540 positions in half a second), then probed by the search for perfect play in the endgame.
- **Ratings:** Glicko-2 leaderboard from round-robin tournaments over a committed opening book.
- **CI strength gate:** every change to the engine plays the base branch in an SPRT match (Sequential Probability Ratio Test) and cannot merge unless it is proven not to be weaker. Stockfish's testing framework decides what ships the same way.
- **Web app:** a 2.5D carved board on a banig mat, drawn in code with a perspective camera (or flat, one key away). Shells are scooped into a hand that floats over the board and dropped one at a time, pits bounce, captures fly to the store, and long relays speed up so no move drags (tap to skip). Bots run in a Web Worker, so the page never freezes; the bot's row shimmers while it searches and the house it picks pulses before it plays. Five levels plus MCTS, and a panel showing what the bot sees. On a phone held upright, the board turns a quarter turn so the houses are big enough to tap.
- **Learning and helpers:** a five-move tutorial on real positions ([play it](https://robertgeraldsenasin.github.io/hasik/#/learn)), a preview that marks every pit a move will touch and what it wins before you commit, hints that score every legal move, undo, a game that survives a reload, a record per opponent and synthesized sound. Research and measurements behind the design: [docs/design/ui-research.md](docs/design/ui-research.md).

## Results

All numbers below are generated from committed files in [`results/`](results/) by `pnpm readme:tables`, and CI fails if they are edited by hand. Bots use fixed node or playout budgets, so every table reproduces exactly on any machine.

<!-- results:roundrobin:start -->
Round robin: 40 game pairs per pairing (80 games), 200 balanced openings, colours swapped within each pair. Hardware: Intel(R) Xeon(R) Processor @ 2.10GHz, 2 cores, 8 GB RAM, linux 6.18.44-fc-v185, Node v22.23.4.

| Bot | Glicko-2 (± 2 RD) | Score vs field | Score vs Greedy | Elo vs Greedy (95% CI) |
| --- | --- | --- | --- | --- |
| Minimax (50k nodes) | 1887 ± 52 | 87.5% | 100.0% | +∞ (won every game) |
| Minimax (5k nodes) | 1807 ± 52 | 79.8% | 98.1% | +688 (+529 to +∞) |
| MCTS (5k playouts) | 1588 ± 52 | 58.5% | 90.0% | +382 (+286 to +561) |
| MCTS (1k playouts) | 1488 ± 52 | 48.9% | 91.9% | +421 (+320 to +633) |
| Greedy | 1177 ± 52 | 18.8% | — | — |
| Random | 1052 ± 52 | 6.6% | 26.3% | −179 (−266 to −110) |
<!-- results:roundrobin:end -->

### Search

<!-- results:search:start -->
Nodes needed to finish a depth-6 search, summed over 10 opening positions:

| Search | Nodes | vs plain minimax |
| --- | --- | --- |
| Plain minimax | 463,805 | — |
| + alpha-beta pruning | 43,036 | 10.8× fewer |
| + move ordering | 9,839 | 47.1× fewer |
| + transposition table | 9,816 | 47.2× fewer |

What each technique is worth in play: the full search vs the same search with one technique off, both at 10,000 nodes per move, 40 game pairs each:

| Technique switched off | Full search W/D/L | Elo gained by the technique (95% CI) |
| --- | --- | --- |
| Transposition table | +39 =6 −35 | +17 (−22 to +57) |
| Move ordering | +40 =6 −34 | +26 (−17 to +70) |
| Extra-turn extension | +37 =6 −37 | 0 (−34 to +34) |
| Alpha-beta pruning | +54 =6 −20 | +158 (+101 to +223) |

Engine speed: perft 1,548,418 leaves/s (depth 6, 48,263 leaves); search 783,514 nodes/s, average depth 7.6 at 200 ms and 9.2 at 1 s. Hardware: Intel(R) Xeon(R) Processor @ 2.10GHz, 2 cores, 8 GB RAM, linux 6.18.44-fc-v185, Node v22.23.4.
<!-- results:search:end -->

### Endgame tablebase

<!-- results:tablebase:start -->
Every position with at most N shells on the board, for either side to move, solved by retrograde analysis:

| N | Positions | Solved | Side to move banks more / the same / fewer of the remaining shells | Generated in (warm, first run) |
| --- | --- | --- | --- | --- |
| 6 | 77,520 | 100.0% | 53.7% / 16.1% / 30.1% | 0.06 s, 0.07 s |
| 8 | 639,540 | 100.0% | 57.8% / 12.5% / 29.7% | 0.51 s, 0.53 s |

Exact search (every line played to the end) on random endgames just outside each table:

| Table | Endgames | Nodes without the table | Nodes with it | Saving |
| --- | --- | --- | --- | --- |
| N = 6 | 40 with 10 shells | 32,994 | 9,495 | 3.5× fewer |
| N = 8 | 40 with 12 shells | 164,287 | 23,987 | 6.8× fewer |

Hardware: Intel(R) Xeon(R) Processor @ 2.30GHz, 2 cores, 8 GB RAM, linux 6.18.44-fc-v1157, Node v22.23.5.
<!-- results:tablebase:end -->

## Run it

Requirements: Node 22+ and pnpm (`corepack enable` installs the version pinned in `package.json`).

```bash
git clone https://github.com/robertgeraldsenasin/hasik.git
cd hasik
pnpm install
pnpm dev                     # play locally at http://localhost:5173
pnpm verify                  # everything CI checks: lint, format, types, boundaries, tests
```

Opening the folder in VS Code offers the recommended extensions, and the Run Task and Run and Debug menus have ready-made entries (see [docs/guide/01-local-setup-vscode.md](docs/guide/01-local-setup-vscode.md)). A dev container is included for Codespaces.

| Command | What it does |
| --- | --- |
| `pnpm perft 6` | Move-generation leaf counts and speed from the start position |
| `pnpm arena --a minimax:nodes=20000 --b greedy --pairs 100` | A match between any two bots, colours swapped per opening |
| `pnpm roundrobin --pairs 40` | Full tournament → `results/roundrobin.json` and the web leaderboard |
| `pnpm sprt --base base.mjs --head head.mjs` | The strength-gate test between two engine bundles |
| `pnpm bench` / `pnpm ablation` | Speed, depth and what each search technique is worth |
| `pnpm tablebase` | Generate the endgame tablebases (N = 6 and 8) → `results/tablebase.json` |
| `pnpm readme:tables` | Regenerate the tables above from `results/` |

Bot specs are short strings: `random`, `greedy`, `minimax:depth=3`, `minimax:ms=200`, `minimax:nodes=20000,tt=0`, `minimax:nodes=10000,tb=8` (endgame tablebase), `mcts:playouts=2000,policy=random`.

## Architecture

```mermaid
flowchart LR
  subgraph browser[Browser]
    UI[web app<br/>Canvas board] -- position + spec --> W[Web Worker]
    W -- move + search info --> UI
  end
  subgraph pkgs[packages]
    E[engine<br/>rules, Zobrist, perft]
    B[bots<br/>alpha-beta, MCTS]
    T[tablebase<br/>retrograde endgames]
    R[rating<br/>Glicko-2]
    S[sprt<br/>SPRT, Elo]
    A[arena<br/>matches, CLI]
    P[protocol<br/>typed messages]
  end
  W --> B --> E
  B --> T --> E
  UI --> E
  UI --> P
  A --> B
  A --> R
  A --> S
  CI[GitHub Actions] --> A
  CI -- deploy --> Pages[GitHub Pages]
```

`engine` imports nothing; `tablebase` imports only `engine`; `bots` imports `engine` and `tablebase`. CI enforces these boundaries ([scripts/check-boundaries.mjs](scripts/check-boundaries.mjs)). A tour of the code with the lines worth explaining is in [docs/guide/03-architecture-tour.md](docs/guide/03-architecture-tour.md).

## How it works

- **Rules and indexing.** 16 slots: A's houses 0-6, A's store 7, B's houses 8-14, B's store 15. Opposite house = 14 − i. A precomputed next-slot table per player skips the opponent's store. [ADR-0001](docs/decisions/ADR-0001-rule-variant.md)
- **Extra turns break naive negamax.** After a move that ends in your own store you move again, so the search negates the child score only when the side to move actually changes. A test compares alpha-beta with a classic max/min minimax that never negates, so this bug cannot hide.
- **Endgame tablebase.** Stores never affect future moves, so the 14 house counts and the side to move decide the rest of the game. Each such position is ranked with the combinatorial number system (a perfect hash) and solved by retrograde analysis, layer by layer in ascending shells on the board; the search scores any covered position exactly instead of searching it. [ADR-0009](docs/decisions/ADR-0009-endgame-tablebase.md)
- **Zobrist + transposition table.** 64-bit keys stored as two 32-bit halves (BigInt is too slow), updated incrementally; two-tier buckets; logically cleared per move so the same position always gets the same answer. [ADR-0002](docs/decisions/ADR-0002-hashing-and-transposition-table.md)
- **MCTS.** UCT with ε-greedy playouts. Each node remembers who moved into it, so backpropagation stays correct with extra turns.
- **Glicko-2.** Implements Glickman's paper step by step and reproduces its worked example in a test.
- **SPRT gate.** Paired games (same opening, colours swapped), pentanomial model, fixed node budget, non-regression bounds [−10, 0] Elo or gainer bounds [0, 5]. [ADR-0005](docs/decisions/ADR-0005-sprt-strength-gate.md)

## Testing

| Level | What it proves |
| --- | --- |
| Unit | Every item in the rules checklist, including a move traced by hand from the start position |
| Differential | Thousands of random games under random rule variants agree move-for-move with an independent reference implementation |
| Property (fast-check) | Shells conserved, input never mutated, incremental hash = full recompute, legal moves exact, games terminate |
| Golden | Perft counts at depths 0-6 lock the move generator |
| Search | Alpha-beta = classic minimax; pruning, ordering and the TT never change the root value |
| Statistics | Glickman's Glicko-2 example; hand-computed SPRT values |
| Web | The move preview and its path agree with the engine on every legal move of many positions; every tutorial lesson does what its text says; long moves stay within their time budget; portrait and landscape layouts never overlap houses; a saved game is restored only if every move replays legally; hint mode scores a game-ending move exactly |
| End-to-end | Playwright, on the production build: three moves against level 3; preview, hint, undo and resume after a reload; shortcuts ignore modifier keys; a new game mid-animation; the full tutorial; aim-then-sow on a phone viewport |
| Strength | The SPRT gate on every engine pull request |

## Decisions

[docs/decisions/](docs/decisions/): rule variant, hashing and TT design, name, retiring the hand-written-core constraint, the SPRT gate, hosting, monorepo tooling, the opening book, player helpers, the game UI redesign, and the endgame tablebase.

## What I'd improve

- Reuse the transposition table between moves, and measure whether it gains Elo at fixed time.
- Turn the endgame tablebase on by default once the SPRT gate confirms the gain, and try N = 10.
- Online play with an authoritative server, replays and a live leaderboard (milestone 2).
- A faster engine core (fewer allocations per move, or Rust/WebAssembly) and SPSA tuning of the evaluation weights.
- Pass-and-play for two people on one phone, and a playtest of the tutorial with people who have never seen Sungka.

## Credits and AI use

Built by Zea and Soul (fill in who built what). The code in this repository, including the engine, search, MCTS, Glicko-2 and SPRT, was written with AI assistance and is verified by the test suite described above ([ADR-0004](docs/decisions/ADR-0004-retire-hand-written-core.md)).

Rules follow the variant in [ADR-0001](docs/decisions/ADR-0001-rule-variant.md) and `docs/spec/02_GAME_RULES.md`; regional variants differ. Original name and art; not affiliated with any existing Sungka app.

Licensed under the [MIT License](LICENSE).
