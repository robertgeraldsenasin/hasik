import {
  DEFAULT_RULES,
  type GameState,
  type Player,
  type RuleConfig,
  TOTAL_SHELLS,
  applyMove,
  createRng,
  finalScore,
  fromSlots,
  legalMoves,
} from '@hasik/engine';
import { HOUSE_SLOTS } from '../src/index';

/**
 * Build a position from 14 house counts (A0..A6, B0..B6). The shells that are
 * off the board are split between the stores as `storeA` and the rest.
 */
export function boardState(houses: readonly number[], toMove: Player, storeA?: number): GameState {
  const slots = new Array<number>(16).fill(0);
  houses.forEach((c, h) => (slots[HOUSE_SLOTS[h] as number] = c));
  const off = TOTAL_SHELLS - houses.reduce((a, b) => a + b, 0);
  const a = storeA ?? off;
  slots[7] = a;
  slots[15] = off - a;
  return fromSlots(slots, toMove);
}

/** A uniformly random layout of `shells` shells in 14 houses, with random stores. */
export function randomBoard(seed: number, shells: number): GameState {
  const rng = createRng(seed);
  const houses = new Array<number>(14).fill(0);
  for (let i = 0; i < shells; i++) houses[rng.int(14)]!++;
  const off = TOTAL_SHELLS - shells;
  return boardState(houses, rng.int(2) as Player, rng.int(off + 1));
}

/**
 * Reference solver, deliberately written differently from the tablebase: plays
 * every line out to the end and scores the real final stores from Player A's
 * fixed point of view (A maximises, B minimises). No negation, no stores trick,
 * no table: a sign or bookkeeping bug in the tablebase cannot hide in both.
 */
export function bruteMarginA(s: GameState, rules: RuleConfig = DEFAULT_RULES): number {
  if (s.over) {
    const f = finalScore(s, rules);
    return f.a - f.b;
  }
  let best = s.toMove === 0 ? -Infinity : Infinity;
  for (const m of legalMoves(s)) {
    const v = bruteMarginA(applyMove(s, m, rules).state, rules);
    best = s.toMove === 0 ? Math.max(best, v) : Math.min(best, v);
  }
  return best;
}

/** Every composition of `shells` into 14 houses, generated independently of the ranking code. */
export function allLayouts(shells: number): number[][] {
  const out: number[][] = [];
  const cur = new Array<number>(14).fill(0);
  const rec = (h: number, left: number) => {
    if (h === 13) {
      cur[13] = left;
      out.push(cur.slice());
      return;
    }
    for (let c = 0; c <= left; c++) {
      cur[h] = c;
      rec(h + 1, left - c);
    }
  };
  rec(0, shells);
  return out;
}
