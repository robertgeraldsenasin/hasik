/**
 * The indexing must be a perfect hash: every layout gets its own slot and every
 * slot belongs to exactly one layout. Otherwise two positions would share a value.
 */
import { describe, expect, it } from 'vitest';
import { STORE_A, STORE_B } from '@hasik/engine';
import {
  HOUSE_SLOTS,
  MAX_TABLEBASE_SHELLS,
  binomial,
  boardShells,
  layerOffset,
  layerSize,
  positionsPerSide,
  rankHouses,
  rankSlots,
  unrankHouses,
} from '../src/index';
import { allLayouts, boardState } from './helpers';

describe('table sizes', () => {
  it('matches the state counts in docs/spec/04_ALGORITHMS.md (A7)', () => {
    expect(positionsPerSide(6)).toBe(38_760);
    expect(positionsPerSide(8)).toBe(319_770);
    expect(positionsPerSide(10)).toBe(1_961_256);
  });

  it('lays the layers end to end with no gaps', () => {
    for (let t = 0; t <= MAX_TABLEBASE_SHELLS; t++) {
      expect(layerOffset(t + 1)).toBe(layerOffset(t) + layerSize(t));
      expect(positionsPerSide(t)).toBe(layerOffset(t + 1));
    }
    expect(layerOffset(0)).toBe(0);
    expect(layerSize(0)).toBe(1);
  });

  it('computes binomials and refuses ones outside the table', () => {
    expect(binomial(5, 2)).toBe(10);
    expect(binomial(26, 14)).toBe(9_657_700);
    expect(binomial(3, 4)).toBe(0);
    expect(binomial(-1, 0)).toBe(0);
    expect(() => binomial(40, 2)).toThrow(RangeError);
  });
});

describe('ranking', () => {
  it('is a bijection onto [0, layerSize) for every layout with up to 4 shells', () => {
    for (let t = 0; t <= 4; t++) {
      const layouts = allLayouts(t);
      expect(layouts.length).toBe(layerSize(t));
      const seen = new Set<number>();
      for (const h of layouts) {
        const r = rankHouses(h);
        expect(r).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThan(layerSize(t));
        seen.add(r);
      }
      expect(seen.size).toBe(layouts.length);
    }
  });

  it('unranks back to the same layout', () => {
    for (const t of [0, 1, 5, 8]) {
      const size = layerSize(t);
      const step = Math.max(1, Math.floor(size / 2_000));
      for (let r = 0; r < size; r += step) {
        const h = Array.from(unrankHouses(t, r));
        expect(h.reduce((a, b) => a + b, 0)).toBe(t);
        expect(rankHouses(h)).toBe(r);
      }
      expect(rankHouses(Array.from(unrankHouses(t, size - 1)))).toBe(size - 1);
    }
  });

  it('can unrank into a caller-supplied buffer', () => {
    const buf = new Uint8Array(14);
    expect(unrankHouses(2, 0, buf)).toBe(buf);
    expect(Array.from(buf).reduce((a, b) => a + b, 0)).toBe(2);
  });

  it('rankSlots reads a 16-slot board the same way and ignores the stores', () => {
    for (const h of allLayouts(3)) {
      const s = boardState(h, 0);
      expect(rankSlots(s.slots)).toBe(rankHouses(h));
      expect(boardShells(s.slots)).toBe(3);
    }
    const a = boardState([1, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 3], 0, 0);
    const b = boardState([1, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 3], 0, 92);
    expect(a.slots[STORE_A]).not.toBe(b.slots[STORE_A]);
    expect(a.slots[STORE_B]).not.toBe(b.slots[STORE_B]);
    expect(rankSlots(a.slots)).toBe(rankSlots(b.slots));
  });

  it('maps houses to the right slots (A0..A6, then B0..B6, skipping store A)', () => {
    expect(HOUSE_SLOTS).toEqual([0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14]);
  });

  it('rejects ranks outside the layer', () => {
    expect(() => unrankHouses(2, -1)).toThrow(RangeError);
    expect(() => unrankHouses(2, layerSize(2))).toThrow(RangeError);
    expect(() => unrankHouses(2, 0.5)).toThrow(RangeError);
  });
});
