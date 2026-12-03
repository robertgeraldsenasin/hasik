/**
 * Perfect hashing of board layouts (algorithm A7, "Indexing").
 *
 * The tablebase only cares about the 14 house counts: stores never affect what
 * happens next (ADR-0009). A layout with T shells in 14 houses is a composition
 * of T into 14 parts, and there are C(T + 13, 13) of them. Writing the layout as
 * stars and bars (T shells, 13 bars between the houses) and reading the bar
 * positions b1 < b2 < ... < b13 gives the combinatorial number system:
 *
 *   rank = C(b1, 1) + C(b2, 2) + ... + C(b13, 13)
 *
 * which maps every layout with T shells to a distinct number in [0, C(T + 13, 13)).
 * Layers are stored in ascending T, so a whole table for T <= N has
 * C(N + 14, 14) entries per side to move, with no gaps and no hash collisions.
 *
 * Probing needs only rankSlots(): 14 additions and 13 table lookups.
 */
import { SLOT_COUNT, STORE_A, STORE_B } from '@hasik/engine';

/** Houses in index order: A0..A6 (slots 0-6), then B0..B6 (slots 8-14). */
export const HOUSE_SLOTS: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14];
export const HOUSE_COUNT = 14;
/** Largest N the indexing supports. N = 12 is already 19 million positions. */
export const MAX_TABLEBASE_SHELLS = 12;

const ROWS = MAX_TABLEBASE_SHELLS + HOUSE_COUNT + 1; // n goes up to N + 14
const COLS = HOUSE_COUNT + 1; // k goes up to 14
/** BINOM[n * COLS + k] = C(n, k). Largest entry used is C(26, 14) = 9,657,700, well inside int32. */
const BINOM = (() => {
  const t = new Int32Array(ROWS * COLS);
  for (let n = 0; n < ROWS; n++) {
    t[n * COLS] = 1;
    for (let k = 1; k <= Math.min(n, HOUSE_COUNT); k++)
      t[n * COLS + k] = (t[(n - 1) * COLS + k - 1] as number) + (t[(n - 1) * COLS + k] as number);
  }
  return t;
})();

/** C(n, k) for the range the tablebase uses (0 when k > n). */
export function binomial(n: number, k: number): number {
  if (n < 0 || k < 0 || k > n) return 0;
  if (n >= ROWS || k >= COLS)
    throw new RangeError(`C(${n}, ${k}) is outside the precomputed table`);
  return BINOM[n * COLS + k] as number;
}

/** Number of layouts with exactly `shells` shells in the 14 houses. */
export const layerSize = (shells: number): number => binomial(shells + 13, 13);

/** Number of layouts with fewer than `shells` shells: where layer `shells` starts. */
export const layerOffset = (shells: number): number => binomial(shells + 13, 14);

/** Layouts with at most `maxShells` shells, for one side to move. 38,760 for N = 6; 319,770 for N = 8. */
export const positionsPerSide = (maxShells: number): number => binomial(maxShells + 14, 14);

/** Total shells in the houses (stores excluded). */
export function boardShells(slots: ArrayLike<number>): number {
  let t = 0;
  for (let i = 0; i < SLOT_COUNT; i++) if (i !== STORE_A && i !== STORE_B) t += slots[i] as number;
  return t;
}

/** Rank of the 14 house counts within their layer. `houses` has length 14 (A0..A6, B0..B6). */
export function rankHouses(houses: ArrayLike<number>): number {
  let rank = 0;
  let prefix = 0;
  for (let k = 1; k < HOUSE_COUNT; k++) {
    prefix += houses[k - 1] as number;
    rank += BINOM[(prefix + k - 1) * COLS + k] as number;
  }
  return rank;
}

/** Same as rankHouses, but reads a 16-slot board directly (the hot path when probing). */
export function rankSlots(slots: ArrayLike<number>): number {
  let rank = 0;
  let prefix = 0;
  for (let k = 1; k < HOUSE_COUNT; k++) {
    prefix += slots[k <= 7 ? k - 1 : k] as number; // house k-1 lives in slot k-1 (A side) or k (B side)
    rank += BINOM[(prefix + k - 1) * COLS + k] as number;
  }
  return rank;
}

/**
 * Inverse of rankHouses: the layout with `shells` shells and the given rank.
 * Writes into `out` (length 14) so generation does not allocate per position.
 */
export function unrankHouses(
  shells: number,
  rank: number,
  out: number[] | Uint8Array = new Array<number>(HOUSE_COUNT),
): number[] | Uint8Array {
  if (!Number.isInteger(rank) || rank < 0 || rank >= layerSize(shells))
    throw new RangeError(`rank ${rank} is outside layer ${shells}`);
  // Greedy decoding of the combinatorial number system, largest bar first.
  let r = rank;
  let next = shells + 13; // position just after the last bar
  for (let k = HOUSE_COUNT - 1; k >= 1; k--) {
    let b = next - 1;
    while ((BINOM[b * COLS + k] as number) > r) b--;
    r -= BINOM[b * COLS + k] as number;
    out[k] = next - b - 1; // stars between this bar and the next one
    next = b;
  }
  out[0] = next; // stars before the first bar
  return out;
}
