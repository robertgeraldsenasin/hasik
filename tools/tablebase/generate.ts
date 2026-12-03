/**
 * Endgame tablebase stats -> results/tablebase.json (ADR-0009).
 *  1. Generate the table for each N and time it: the first run (cold, what a page
 *     load sees) and the median of 3 more (warm).
 *  2. Measure what it saves: exact (search-to-the-end) node counts on random
 *     endgames with a few more shells than the table covers, with and without it.
 * Usage: pnpm tablebase            (N = 6 and 8)
 *        pnpm tablebase 10         (any list of N, 1..12)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MinimaxSearch } from '@hasik/bots';
import {
  type GameState,
  type Player,
  TOTAL_SHELLS,
  createRng,
  fromSlots,
  legalMoves,
} from '@hasik/engine';
import { hardware } from '@hasik/arena';
import { HOUSE_SLOTS, generateTablebase } from '@hasik/tablebase';

const root = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const n = (x: number) => x.toLocaleString('en-US');

const sizes = process.argv
  .slice(2)
  .filter((a) => /^\d+$/.test(a))
  .map(Number);
const list = sizes.length ? sizes : [6, 8];

/** Seeded random endgame: `shells` shells spread over the houses, random stores and mover. */
function randomBoard(seed: number, shells: number): GameState {
  const rng = createRng(seed);
  const slots = new Array<number>(16).fill(0);
  for (let i = 0; i < shells; i++) slots[HOUSE_SLOTS[rng.int(14)] as number]!++;
  const off = TOTAL_SHELLS - shells;
  slots[7] = rng.int(off + 1);
  slots[15] = off - (slots[7] as number);
  return fromSlots(slots, rng.int(2) as Player);
}

const rows = list.map((maxShells) => {
  const t0 = performance.now();
  let tb = generateTablebase({ maxShells }); // first run includes JIT warm-up, as a page load would
  const firstRun = (performance.now() - t0) / 1000;
  const times: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t = performance.now();
    tb = generateTablebase({ maxShells });
    times.push(performance.now() - t);
  }
  const seconds = median(times) / 1000;
  console.log(
    `Tablebase: solved ${n(tb.stats.solved)} of ${n(tb.stats.positions)} positions (N = ${maxShells}) in ${seconds.toFixed(2)} s (first run ${firstRun.toFixed(2)} s)`,
  );

  // Exact search on endgames just outside the table: every line is searched to the end.
  const shells = maxShells + 4;
  const positions: GameState[] = [];
  for (let seed = 1; positions.length < 40; seed++) {
    const s = randomBoard(seed, shells);
    if (legalMoves(s).length >= 2) positions.push(s);
  }
  let plain = 0;
  let probed = 0;
  for (const s of positions) {
    const a = new MinimaxSearch().search(s, { depth: 64 });
    const b = new MinimaxSearch({ tablebase: tb }).search(s, { depth: 64 });
    if (a.score + 0 !== b.score + 0) throw new Error('tablebase changed an exact search result');
    plain += a.nodes;
    probed += b.nodes;
  }
  console.log(
    `  exact search on ${positions.length} endgames with ${shells} shells: ${n(plain)} nodes plain, ${n(probed)} with the table`,
  );

  return {
    maxShells,
    ...tb.stats,
    checksum: tb.checksum().toString(16).padStart(8, '0'),
    seconds: Math.round(seconds * 100) / 100,
    firstRunSeconds: Math.round(firstRun * 100) / 100,
    exactSearch: { positions: positions.length, shells, plainNodes: plain, tablebaseNodes: probed },
  };
});

const out = {
  kind: 'tablebase',
  generatedAt: new Date().toISOString(),
  hardware: hardware(),
  rows,
};
mkdirSync(root('results'), { recursive: true });
writeFileSync(root('results/tablebase.json'), JSON.stringify(out, null, 2) + '\n');
console.log('Wrote results/tablebase.json');
