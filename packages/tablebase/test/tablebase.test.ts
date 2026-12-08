/**
 * Tablebase correctness. The main check compares the table with a brute-force
 * solver that plays every line out and scores the real final stores from
 * Player A's fixed point of view (test/helpers.ts). The "tablebase value = full
 * search" check against minimax lives in packages/bots/test/tablebase.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, type Player, applyMove, legalMoves, makeRules } from '@hasik/engine';
import {
  Tablebase,
  generateTablebase,
  getTablebase,
  layerSize,
  positionsPerSide,
  rulesKey,
  unrankHouses,
} from '../src/index';
import { boardState, bruteMarginA, randomBoard } from './helpers';

const tb6 = getTablebase(6);
// 0 - margin rather than -margin, so a drawn margin stays 0 and not -0.
const fromA = (margin: number, toMove: Player) => (toMove === 0 ? margin : 0 - margin);

describe('generation', () => {
  it('solves every position with up to 6 shells (golden numbers, like perft)', () => {
    expect(tb6.stats).toEqual({
      positions: 77_520,
      solved: 77_520,
      unknown: 0,
      wins: 41_654,
      draws: 12_494,
      losses: 23_372,
      sameLayerMoves: 0,
      maxPasses: 1,
    });
    expect(tb6.checksum()).toBe(0xbbe307c1);
  });

  it('is deterministic', () => {
    const again = generateTablebase({ maxShells: 6 });
    expect(again.checksum()).toBe(tb6.checksum());
    expect(again.stats).toEqual(tb6.stats);
  });

  it('agrees with the smaller table on the positions they share', () => {
    const tb3 = generateTablebase({ maxShells: 3 });
    for (let t = 0; t <= 3; t++)
      for (let r = 0; r < layerSize(t); r++) {
        const h = Array.from(unrankHouses(t, r));
        for (const side of [0, 1] as const)
          expect(tb3.probe(boardState(h, side))).toBe(tb6.probe(boardState(h, side)));
      }
  });

  it('rejects bad options', () => {
    expect(() => generateTablebase({ maxShells: 0 })).toThrow(RangeError);
    expect(() => generateTablebase({ maxShells: 13 })).toThrow(RangeError);
    expect(() => generateTablebase({ maxShells: 2.5 })).toThrow(RangeError);
    expect(() => generateTablebase({ maxShells: 2, maxPasses: 0 })).toThrow(RangeError);
  });

  it('refuses a value array of the wrong size', () => {
    expect(() => new Tablebase(2, DEFAULT_RULES, new Int8Array(3), tb6.stats)).toThrow(RangeError);
  });
});

describe('values', () => {
  it('matches brute force on every position with up to 4 shells', () => {
    let checked = 0;
    for (let t = 0; t <= 4; t++)
      for (let r = 0; r < layerSize(t); r++) {
        const h = Array.from(unrankHouses(t, r));
        for (const side of [0, 1] as const) {
          const s = boardState(h, side, 40);
          expect(fromA(tb6.perfectMargin(s)!, side)).toBe(bruteMarginA(s));
          checked++;
        }
      }
    expect(checked).toBe(2 * positionsPerSide(4));
  });

  it('matches brute force on random positions with 5 and 6 shells', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const s = randomBoard(seed, 5 + (seed % 2));
      expect(fromA(tb6.perfectMargin(s)!, s.toMove)).toBe(bruteMarginA(s));
    }
  });

  it('does not depend on the stores', () => {
    const h = [0, 2, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0];
    const base = tb6.probe(boardState(h, 0, 0));
    for (const storeA of [1, 45, 92]) expect(tb6.probe(boardState(h, 0, storeA))).toBe(base);
  });

  it('is symmetric: swapping the sides and the mover gives the same value', () => {
    for (let seed = 200; seed < 400; seed++) {
      const s = randomBoard(seed, 1 + (seed % 6));
      const h = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14].map((i) => s.slots[i] as number);
      const mirrored = [...h.slice(7), ...h.slice(0, 7)];
      const other: Player = s.toMove === 0 ? 1 : 0;
      expect(tb6.probe(boardState(mirrored, other))).toBe(tb6.probe(s));
    }
  });

  it('gives a finished game the end-of-game value: the opponent keeps their houses', () => {
    const s = boardState([0, 0, 0, 0, 0, 0, 0, 1, 0, 2, 0, 0, 0, 0], 0);
    expect(s.over).toBe(true);
    expect(tb6.probe(s)).toBe(-3);
    expect(tb6.bestMoves(s)).toEqual([]);
    expect(tb6.probe(boardState(new Array<number>(14).fill(0), 1))).toBe(0);
  });

  it('values every move, and the best ones keep the perfect margin', () => {
    for (let seed = 500; seed < 600; seed++) {
      const s = randomBoard(seed, 2 + (seed % 5));
      if (s.over) continue;
      const mv = tb6.moveValues(s)!;
      expect(mv.map((x) => x.move)).toEqual(legalMoves(s));
      expect(Math.max(...mv.map((x) => x.value))).toBe(tb6.probe(s));
      const margin = tb6.perfectMargin(s)!;
      for (const m of tb6.bestMoves(s)!) {
        const child = applyMove(s, m).state;
        const childMargin = tb6.perfectMargin(child)!;
        expect(child.toMove === s.toMove ? childMargin : -childMargin).toBe(margin);
      }
    }
  });

  it('answers undefined for positions it does not cover', () => {
    const s = randomBoard(7, 7);
    expect(tb6.covers(s)).toBe(false);
    expect(tb6.indexOf(s)).toBe(-1);
    expect(tb6.probe(s)).toBeUndefined();
    expect(tb6.perfectMargin(s)).toBeUndefined();
    expect(tb6.moveValues(s)).toBeUndefined();
    expect(tb6.bestMoves(s)).toBeUndefined();
  });
});

describe('rule variants', () => {
  const variants = {
    'no relay sowing': { relaySowing: false },
    'no extra turns': { extraTurnOnStore: false },
    'landing shell stays': { captureIncludesLandingShell: false },
    'capture needs a non-empty opposite house': { captureRequiresNonEmptyOpposite: true },
    'leftovers to the capturer': { remainingShellsGoTo: 'capturer' as const },
    'no relay, landing shell stays': { relaySowing: false, captureIncludesLandingShell: false },
  };

  for (const [name, overrides] of Object.entries(variants)) {
    it(`${name}: solves everything (no cycles) and matches brute force`, () => {
      const rules = makeRules(overrides);
      const tb = generateTablebase({ maxShells: 4, rules });
      expect(tb.stats.unknown).toBe(0);
      for (let seed = 1; seed <= 60; seed++) {
        const s = randomBoard(seed * 7, 1 + (seed % 4));
        expect(fromA(tb.perfectMargin(s)!, s.toMove)).toBe(bruteMarginA(s, rules));
      }
    });
  }

  it('solves same-layer moves by repeated passes when a variant allows them', () => {
    const tb = generateTablebase({ maxShells: 4, rules: makeRules({ relaySowing: false }) });
    expect(tb.stats.sameLayerMoves).toBeGreaterThan(0);
    expect(tb.stats.maxPasses).toBeGreaterThan(1);
  });

  it('marks positions UNKNOWN when the pass cap is hit, and probe then declines', () => {
    const rules = makeRules({ relaySowing: false });
    const tb = generateTablebase({ maxShells: 3, rules, maxPasses: 1 });
    expect(tb.stats.unknown).toBeGreaterThan(0);
    expect(tb.stats.solved + tb.stats.unknown).toBe(tb.stats.positions);
    let declined = 0;
    for (let seed = 1; seed <= 200; seed++)
      if (tb.probe(randomBoard(seed, 3)) === undefined) declined++;
    expect(declined).toBeGreaterThan(0);
  });
});

describe('sharing', () => {
  it('returns the same instance for the same N and rules', () => {
    expect(getTablebase(6)).toBe(tb6);
    expect(getTablebase(6, makeRules({}))).toBe(tb6);
    expect(getTablebase(3, makeRules({ relaySowing: false }))).not.toBe(getTablebase(3));
  });

  it('keys rules by everything that affects play', () => {
    expect(rulesKey(makeRules({ throwOnSowLimit: true }))).toBe(rulesKey(DEFAULT_RULES));
    expect(rulesKey(makeRules({ relaySowing: false }))).not.toBe(rulesKey(DEFAULT_RULES));
  });
});
