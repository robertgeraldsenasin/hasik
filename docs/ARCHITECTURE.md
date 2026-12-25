# Architecture

How Hasik is built today (November 2026, after milestone 1 and the play-experience update). The
original planning document is [`spec/03_ARCHITECTURE.md`](spec/03_ARCHITECTURE.md); where they differ,
this file describes the code as it is. Decisions behind each choice are in [`decisions/`](decisions/README.md).

Diagrams follow the C4 model (context → containers → components) and render on GitHub.

## 1. Context

```mermaid
flowchart LR
  player([Player]) -->|plays in the browser| web[Hasik web app<br/>GitHub Pages]
  dev([Maintainer]) -->|pull requests| gh[GitHub repo]
  gh -->|ci · strength gate · deploy · nightly| actions[GitHub Actions]
  actions -->|static build| web
  actions -->|PR comments, issues| gh
```

Milestone 1 has no server: everything a player touches runs in the browser. The server, database and
replays are milestone 2 ([roadmap](guide/08-roadmap.md)).

## 2. Containers

```mermaid
flowchart TB
  subgraph browser[Browser]
    ui[UI thread<br/>views · Canvas board · game state]
    wk[Web Worker<br/>bots search here]
    ls[(localStorage<br/>settings · saved game · record)]
    ui <-->|protocol: think · analyze| wk
    ui <--> ls
  end
  subgraph node[Node, on a laptop or in CI]
    cli[Arena CLI<br/>matches · round robin · SPRT]
    pool[Worker-thread pool]
    cli --> pool
  end
  libs[[Shared packages<br/>engine · bots · rating · sprt · protocol]]
  ui -.uses.-> libs
  wk -.uses.-> libs
  pool -.uses.-> libs
  results[(results/*.json · *.jsonl)]
  cli --> results
  results -->|pnpm readme:tables| readme[README tables]
```

The same engine and bots run unchanged in the browser worker, in Node worker threads and in tests,
because they are pure, dependency-free and deterministic (ADR-0004, ADR-0007).

## 3. Packages and boundaries

```mermaid
flowchart BT
  engine[engine<br/>rules · PRNG · Zobrist · perft]
  bots[bots<br/>random · greedy · minimax · MCTS]
  rating[rating<br/>Glicko-2]
  sprt[sprt<br/>SPRT math · Elo]
  protocol[protocol<br/>worker + WebSocket messages, zod]
  arena[arena<br/>games · pairs · pool · CLI]
  web[apps/web]
  bots --> engine
  arena --> engine
  arena --> bots
  arena --> rating
  arena --> sprt
  web --> engine
  web --> bots
  web --> protocol
```

Arrows point from importer to imported. `scripts/check-boundaries.mjs` enforces this in CI by reading
both `package.json` dependencies and the actual import statements; `engine`, `rating` and `sprt` have no
runtime dependencies at all.

| Package    | Responsibility                                                                                                                                       | Key entry points                                                                               |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `engine`   | Rules (every regional variant is a flag), move generation with traced sowing events, incremental Zobrist hashing, seeded PRNG, perft                 | `applyMove`, `applyMoveTraced`, `legalMoves`, `finalScore`, `createRng`, `deriveSeed`, `perft` |
| `bots`     | Bot registry and specs (`minimax:nodes=50000`), negamax alpha-beta with iterative deepening and a two-tier TT, move ordering, evaluation, MCTS (UCT) | `createBot`, `LEVELS`, `terminalScore`                                                         |
| `rating`   | Glicko-2                                                                                                                                             | `updateRating`                                                                                 |
| `sprt`     | SPRT (pentanomial), Elo estimates and intervals                                                                                                      | `sprtStatus`                                                                                   |
| `arena`    | Paired games over the opening book, worker-thread pool, CLI (`match`, `roundrobin`, `sprt`)                                                          | `playPair`, `pool.ts`, `cli.ts`                                                                |
| `protocol` | Shared message types: worker `think`/`analyze` requests and responses; WebSocket schemas for M2                                                      | `worker.ts`, `ws.ts`                                                                           |
| `apps/web` | Vite app: views, Canvas board, worker client, game helpers, audio                                                                                    | see section 4                                                                                  |
| `tools/`   | Opening book generator, benchmarks, ablation runs                                                                                                    | `openings/generate.ts`, `bench/*.ts`                                                           |

## 4. The web app

```mermaid
flowchart LR
  main[main.ts<br/>hash router · error notice] --> play[views/play.ts<br/>game loop]
  main -. "import()" .-> lb[views/leaderboard.ts]
  main -. "import()" .-> about[views/about.ts]
  main -. "import()" .-> replay[views/replay.ts<br/>replay viewer]
  main --> pwa[pwa.ts<br/>service worker · install · update bar]
  replay --> board
  replay --> game
  play --> board[board/scene.ts + camera.ts + pacing.ts + layout.ts<br/>2.5D animated Canvas scene]
  play --> game[game/<br/>notation · preview · save · lessons<br/>opponents · replay-code · replay-model]
  play --> device[ui/device.ts<br/>haptics · wake lock · share]
  play --> ui[ui/icons.ts<br/>icons, opponent emblems]
  play --> help[views/help.ts]
  play --> audio[audio/sound.ts<br/>Web Audio]
  play --> client[worker/client.ts<br/>promises, timeout, retry]
  client <--> worker[worker/bot.worker.ts]
  worker --> analyze[worker/analyze.ts<br/>hint scores]
```

| Module                 | Does                                                                                                    | Tested by                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `views/play.ts`        | Game loop, tutorial, seats and dock, opponent picker, dialogs, keyboard                                 | e2e (Playwright), desktop and phone viewports                                                           |
| `game/preview.ts`      | What a house would do: landing slot, extra turn, relays, captures, store gain                           | unit: agrees with the engine on every legal move of many positions                                      |
| `game/save.ts`         | Validated localStorage (settings, saved game, record); replay of saved moves; undo target               | unit: malformed input, illegal replays, streaks                                                         |
| `game/notation.ts`     | Move text, score formatting, per-player stats, share text                                               | unit                                                                                                    |
| `worker/analyze.ts`    | Scores every legal move for hint mode                                                                   | unit: exact score for a game-ending move                                                                |
| `worker/client.ts`     | Request/response over `postMessage`; timeout; worker replacement; `CancelledError`                      | e2e                                                                                                     |
| `board/layout.ts`      | Slot geometry in landscape and portrait, hit testing, stable shell spots                                | unit: opposite houses line up, no overlaps, tap sizes                                                   |
| `board/camera.ts`      | 2.5D projection: board space to screen for a tilted or overhead camera, fitted to the canvas            | unit: near is lower and bigger, lines stay level, everything fits                                       |
| `board/pacing.ts`      | Time budget per move, relay and capture pauses, speed scale                                             | unit: long relays stay short, never slows down mid-move                                                 |
| `board/scene.ts`       | Animated scene: hand, drops, captures, preview beads, hint chips, bot telegraph                         | e2e, screenshots                                                                                        |
| `game/lessons.ts`      | The five tutorial positions and their copy                                                              | unit: every lesson does what its text says                                                              |
| `game/replay-code.ts`  | Replay links: a game packed into a short URL-safe code, validated through the engine (ADR-0012)         | unit: round trips, tampered links rejected                                                              |
| `game/replay-model.ts` | Positions, move log, lead per move and lead changes for the replay viewer                               | unit: final score matches the engine                                                                    |
| `game/review.ts`       | Game review: winning chances, grades, summary and wording, from the worker's per-move scores (ADR-0014) | unit: every grade limit, proven results, a whole game with the real search; e2e: review and tour a game |
| `views/replay.ts`      | Replay viewer: step, play, scrub, move list, share                                                      | e2e: watch, step, share, open on a fresh device                                                         |
| `board/fit.ts`         | Board size from the height left free on this screen; side layout on short landscape screens             | unit + e2e on four device sizes                                                                         |
| `ui/device.ts`         | Haptics, screen wake lock, share sheet or clipboard; each one optional                                  | e2e (share via clipboard)                                                                               |
| `ui/notice.ts`         | Bar with one action: Reload for updates, Undo after a new game (ADR-0013)                               | e2e: undo a new game                                                                                    |
| `pwa.ts`               | Service worker registration, install button, update bar (vite-plugin-pwa)                               | e2e: offline play after install                                                                         |

### The game loop

```mermaid
stateDiagram-v2
  [*] --> HumanTurn: new game / resume
  HumanTurn --> Animating: play a house
  HumanTurn --> Hinting: H / Hint
  Hinting --> HumanTurn: scores drawn
  Animating --> HumanTurn: extra turn
  Animating --> BotThinking: turn passes
  Animating --> GameOver: no shells to move
  BotThinking --> Animating: legal move from the worker
  BotThinking --> BotError: worker crash or timeout
  BotError --> BotThinking: Retry
  GameOver --> HumanTurn: undo
  GameOver --> [*]: result dialog
  HumanTurn --> Lesson: Learn / first-visit offer
  Lesson --> HumanTurn: finish or skip (saved game resumes)
```

**Animation.** `play()` hands the engine's traced events to `BoardScene.playMove`, which animates them on
its own clock and resolves `false` if cancelled. The scene only shows moves; when a move finishes, the
counts are reset from the engine's position, so the picture can never drift from the game. Move length
is budgeted by `pacing.ts` (ADR-0010).

**Cancellation.** Every asynchronous step (an animation, a bot search, a hint) records the game
`token` when it starts and stops if the token has changed when it resumes. New game, undo and leaving
the page all bump the token and cancel the worker, so stale work can never apply a move to the wrong
game. `play()` returns whether it completed, and callers only continue when it did. This closed the
race recorded in the [debug log](debug-log.md) (2026-11-16).

**Hint mode.** The UI sends `analyze` with the position and a fixed node budget
(`minimax:nodes=30000`). The worker applies each legal move and searches the child. If the mover keeps
the turn (an extra turn), the child's score is already from the mover's view; otherwise it is negated:
the same sign rule as the search itself. Game-ending children use `terminalScore` directly.

**Persistence.** Settings, the game in progress (seed, opponent, side, move list) and the record live in
`localStorage`. Everything read back is validated, and a saved game is restored only if every move
replays legally through the engine. Games that used hints or undo are not counted in the record
(ADR-0009).

### A bot move, end to end

```mermaid
sequenceDiagram
  participant P as play.ts
  participant C as client.ts
  participant W as bot.worker.ts
  participant E as engine
  P->>C: think(encodePosition, spec, deriveSeed(seed, ply))
  C->>W: postMessage {type: think, id}
  W->>W: createBot(spec), search with limits.now = performance.now
  W-->>C: {type: move, id, move, score, depth, nodes, pv}
  C-->>P: resolve (or reject on timeout / crash → worker replaced)
  P->>E: isLegalMove(state, move)
  P->>E: applyMoveTraced(state, move)
  E-->>P: events (pickup, drop, capture)
  P->>P: pulse the chosen house, animate the events, then next turn
```

## 5. CI/CD

```mermaid
flowchart LR
  pr[Pull request] --> ci[ci<br/>lint · typecheck · test + coverage · build · e2e]
  pr -->|engine, bots or openings changed| gate[strength-gate<br/>SPRT head vs base]
  gate -->|comment + pass/fail| pr
  ci --> merge{squash merge}
  gate --> merge
  merge --> cimain[ci on main]
  cimain -->|success| deploy[deploy<br/>build · Pages · health check]
  nightly[nightly 03:17 Manila<br/>round robin, fresh seed] -->|rating regression| issue[GitHub issue]
```

| Workflow            | Trigger                                                           | Gate                                                                                                                                                |
| ------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`            | every push to main, every PR                                      | ESLint (incl. the clock/random ban), Prettier, dependency boundaries, README tables, typecheck, Vitest with coverage gates, build, Playwright smoke |
| `strength-gate.yml` | PRs touching `packages/engine`, `packages/bots`, `tools/openings` | SPRT must not reject the head as weaker (ADR-0005); labels choose the mode                                                                          |
| `deploy.yml`        | `ci` succeeded on main                                            | builds for the `/hasik/` sub-path, deploys to Pages, then fetches the live site as a health check                                                   |
| `nightly.yml`       | daily 19:17 UTC                                                   | fresh-seed round robin; opens an issue on a rating regression                                                                                       |

`main` is protected; merges are squash-only and merged branches are deleted automatically.

## 6. Determinism and reproducibility

- No `Math.random`, `Date.now` or `performance.now` in engine, bots, rating, sprt (ESLint rule). Clocks
  are injected through `limits.now`; the web worker is the only place that passes a real clock.
- All randomness comes from `createRng(seed)`; per-move seeds from `deriveSeed(gameSeed, ply)`.
- The TT is logically cleared each move, so a position and limits always give the same move.
- Matches use node or playout budgets, not time, so every number in `results/` can be regenerated
  exactly, and the README tables are generated from those files (CI fails on hand edits).

## 7. Testing at a glance

| Layer        | Examples                                                                                                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine       | Perft golden values; property test: 98 shells conserved, input never mutated, incremental hash exact; every rule flag                                                                                         |
| Bots         | Alpha-beta matches classic max/min minimax at depths 1–4; pruning, ordering and the TT don't change the root value; extra turns chained before captures; determinism; minimax beats greedy, MCTS beats random |
| Rating, SPRT | Glickman (2013) worked example; SPRT against a hand computation; no decision before the minimum sample; unbounded Elo intervals reported as infinite                                                          |
| Arena        | In-thread and worker-thread runs give identical, ordered results                                                                                                                                              |
| Web          | Preview vs engine on many positions; storage parsing; replay; hint scores; Playwright smoke (help, preview, hint, undo, resume, modifier keys, leaderboard)                                                   |

Details: [guide/06-testing-and-ci.md](guide/06-testing-and-ci.md).

## 8. Planned for milestone 2 (not built yet)

```mermaid
flowchart LR
  web[web app] -->|WebSocket| server[Fastify server<br/>authoritative rooms]
  server --> engine2[engine: validates every move]
  server --> db[(Postgres<br/>games · replays)]
  server -.->|bot moves| bots2[bots]
```

Plus an endgame tablebase, TT reuse between moves, Docker and a hosting ADR. The WebSocket message
schemas already exist in `packages/protocol/src/ws.ts`.
