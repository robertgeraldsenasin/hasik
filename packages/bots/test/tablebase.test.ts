/**
 * Minimax with the endgame tablebase (ADR-0011). The roadmap's acceptance test:
 * the tablebase value must equal a full search, and using the table inside the
 * search must not change an exact result, only make it cheaper.
 */
import { describe, expect, it } from 'vitest';
import {
  type GameState,
  type Player,
  TOTAL_SHELLS,
  applyMove,
  createRng,
  fromSlots,
  initialState,
  legalMoves,
  makeRules,
} from '@hasik/engine';
import { generateTablebase, getTablebase } from '@hasik/tablebase';
import { MinimaxSearch, type SearchReport, createBot, scoreFromMargin } from '../src/index';

const tb = getTablebase(6);
const HOUSES = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14];

/** Random layout of `shells` shells in the houses, random stores, random side to move. */
function randomBoard(seed: number, shells: number): GameState {
  const rng = createRng(seed);
  const slots = new Array<number>(16).fill(0);
  for (let i = 0; i < shells; i++) slots[HOUSES[rng.int(14)] as number]!++;
  const off = TOTAL_SHELLS - shells;
  slots[7] = rng.int(off + 1);
  slots[15] = off - (slots[7] as number);
  return fromSlots(slots, rng.int(2) as Player);
}

/** Negamax can return -0 for a draw; compare scores as numbers, not with Object.is. */
const num = (x: number) => x + 0;

/** Search deep enough that every line reaches the end of the game (each move banks a shell). */
const fullSearch = (s: GameState, withTb: boolean) =>
  new MinimaxSearch(withTb ? { tablebase: tb } : {}).search(s, { depth: 40 });

describe('tablebase value = full search', () => {
  it('on random positions with 1-6 shells on the board', () => {
    let checked = 0;
    for (let seed = 1; checked < 80; seed++) {
      const s = randomBoard(seed, 1 + (seed % 6));
      if (legalMoves(s).length < 2) continue;
      const exact = scoreFromMargin(tb.perfectMargin(s)!);
      const plain = fullSearch(s, false);
      expect(num(plain.score)).toBe(exact);
      expect(tb.bestMoves(s)).toContain(plain.move);

      const probed = fullSearch(s, true);
      expect(num(probed.score)).toBe(exact);
      expect(probed.perfect).toBe(true);
      expect(probed.depth).toBe(1);
      expect(tb.bestMoves(s)).toContain(probed.move);
      checked++;
    }
  });

  it('keeps an exact search exact, with fewer nodes, when only the leaves are in the table', () => {
    let saved = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const s = randomBoard(seed * 13, 8 + (seed % 2));
      if (legalMoves(s).length < 2) continue; // forced moves skip the search entirely
      const plain = fullSearch(s, false);
      const probed = fullSearch(s, true);
      expect(num(probed.score)).toBe(num(plain.score));
      expect(probed.perfect).toBe(false);
      expect(probed.tbHits).toBeGreaterThan(0);
      expect(probed.nodes).toBeLessThanOrEqual(plain.nodes);
      saved += plain.nodes - probed.nodes;
    }
    expect(saved).toBeGreaterThan(0);
  });

  it('reports the exact score for a forced move at a covered root', () => {
    // A has a single shell in A6: one legal move, which ends in A's store.
    const slots = new Array<number>(16).fill(0);
    slots[6] = 1;
    slots[8] = 2;
    slots[7] = 50;
    slots[15] = TOTAL_SHELLS - 53;
    const s = fromSlots(slots, 0);
    const r = new MinimaxSearch({ tablebase: tb }).search(s, { depth: 5 });
    expect(r.move).toBe(6);
    expect(r.nodes).toBe(0);
    expect(r.perfect).toBe(true);
    expect(r.tbHits).toBe(1);
    expect(r.score).toBe(scoreFromMargin(tb.perfectMargin(s)!));
  });
});

describe('search without a tablebase', () => {
  it('reports no hits and no perfect play', () => {
    const r = new MinimaxSearch().search(randomBoard(3, 4), { depth: 40 });
    expect(r.tbHits).toBe(0);
    expect(r.perfect).toBe(false);
  });
});

describe('failure paths', () => {
  it('refuses a table generated for different rules', () => {
    const other = generateTablebase({ maxShells: 2, rules: makeRules({ relaySowing: false }) });
    expect(() => new MinimaxSearch({ tablebase: other })).toThrow('different rules');
    const matching = new MinimaxSearch({
      tablebase: other,
      rules: makeRules({ relaySowing: false }),
    });
    expect(matching.opts.tablebase).toBe(other);
  });
});

describe('registry', () => {
  it('tb=N turns the tablebase on and shares the table', () => {
    const s = randomBoard(11, 5);
    const on = createBot('minimax:depth=3,tb=6');
    const r = on.bot.think(s, { ...on.limits, seed: 1 }) as SearchReport;
    expect(r.perfect).toBe(true);
    expect(tb.bestMoves(s)).toContain(r.move);
    const off = createBot('minimax:depth=3,tb=0');
    const r0 = off.bot.think(s, { ...off.limits, seed: 1 }) as SearchReport;
    expect(r0.perfect).toBe(false);
  });

  it('rejects table sizes it cannot build', () => {
    expect(() => createBot('minimax:tb=13')).toThrow(RangeError);
    expect(() => createBot('minimax:tb=-1')).toThrow(RangeError);
    expect(() => createBot('minimax:tb=2.5')).toThrow(RangeError);
  });

  it('plays a whole game with the table switched on', () => {
    // Pass the spec's limits to think(): without them the node budget is ignored,
    // every move searches without a limit and this game took about 10 s, not 0.1 s.
    const minimax = createBot('minimax:nodes=3000,tb=6');
    const greedy = createBot('greedy');
    let s = initialState();
    let perfectMoves = 0;
    let tbHits = 0;
    while (!s.over) {
      const side = s.toMove === 0 ? minimax : greedy;
      const r = side.bot.think(s, { ...side.limits, seed: s.ply }) as SearchReport;
      if (s.toMove === 0) {
        if (r.perfect) perfectMoves++;
        tbHits += r.tbHits;
      }
      s = applyMove(s, r.move).state;
    }
    expect(s.over).toBe(true);
    expect(perfectMoves).toBeGreaterThan(0);
    expect(tbHits).toBeGreaterThan(0);
  });
});
