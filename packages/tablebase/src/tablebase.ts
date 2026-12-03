/**
 * Retrograde-analysis endgame tablebase (algorithm A7, ADR-0009).
 *
 * Key insight from the spec: stores never affect future moves, so the 14 house
 * counts plus the side to move decide the rest of the game. For every such
 * position with at most N shells on the board the table stores
 *
 *   V = (shells the side to move will still bank) - (shells the opponent will still bank)
 *
 * under perfect play by both sides, counting the end-of-game rule for shells left
 * in houses. The final margin of the game is then simply
 *
 *   (my store - opponent's store) + V
 *
 * which is exactly what search needs (bots/search/minimax.ts converts it to its
 * win/loss score scale).
 *
 * Generation runs by layers of T = shells on the board, ascending. A move that
 * banks shells (sows into the mover's store, or captures) leads to a smaller T,
 * which is already solved. A move that banks nothing stays in layer T, so a layer
 * is solved by value iteration: resolve every position whose children are all
 * known, repeat until a pass makes no progress, and mark whatever is left
 * UNKNOWN (that would be a cycle). ADR-0009 shows no position can be left over
 * under any rule variant the engine supports; a test checks it for every variant.
 *
 * Every move is played by the engine's own applyMove, so the table can never
 * disagree with the rules the game actually uses.
 */
import {
  DEFAULT_RULES,
  type GameState,
  type Player,
  type RuleConfig,
  SLOT_COUNT,
  STORE_A,
  STORE_B,
  TOTAL_SHELLS,
  applyMove,
  finalScore,
  fromSlots,
  legalMoves,
} from '@hasik/engine';
import {
  HOUSE_COUNT,
  HOUSE_SLOTS,
  MAX_TABLEBASE_SHELLS,
  boardShells,
  layerOffset,
  layerSize,
  positionsPerSide,
  rankSlots,
  unrankHouses,
} from './indexing';

/** Stored for positions the generator could not resolve. Never returned by probe(). */
export const UNKNOWN = -128;

export interface TablebaseStats {
  /** Positions in the table (both sides to move). */
  readonly positions: number;
  /** Positions with a proven value. */
  readonly solved: number;
  /** Positions left UNKNOWN (0 for every supported rule variant). */
  readonly unknown: number;
  /** Solved positions where the side to move gains more than the opponent from here. */
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
  /** Moves that banked no shells and so stayed in the same layer (0 under the default rules). */
  readonly sameLayerMoves: number;
  /** Most value-iteration passes any layer needed. */
  readonly maxPasses: number;
}

export interface TablebaseOptions {
  /** Largest number of shells on the board to solve, 1..12. */
  readonly maxShells: number;
  readonly rules?: RuleConfig;
  /** Value-iteration passes per layer before the rest is declared UNKNOWN. */
  readonly maxPasses?: number;
}

/** Value of one legal move, from the mover's point of view (same scale as V). */
export interface MoveValue {
  readonly move: number;
  readonly value: number;
}

/**
 * A stable text key for a rule set. A table is only valid for the rules it was
 * generated with; search compares keys before using one.
 */
export function rulesKey(rules: RuleConfig): string {
  const r = rules as unknown as Record<string, unknown>;
  return Object.keys(r)
    .filter((k) => k !== 'throwOnSowLimit') // changes error handling, not play
    .sort()
    .map((k) => `${k}=${String(r[k])}`)
    .join(';');
}

export class Tablebase {
  /** Entries per side to move. */
  readonly perSide: number;

  constructor(
    readonly maxShells: number,
    readonly rules: RuleConfig,
    private readonly values: Int8Array,
    readonly stats: TablebaseStats,
  ) {
    this.perSide = positionsPerSide(maxShells);
    if (values.length !== 2 * this.perSide)
      throw new RangeError(`expected ${2 * this.perSide} values, got ${values.length}`);
  }

  /** True when the position has few enough shells on the board to be in the table. */
  covers(s: GameState): boolean {
    return boardShells(s.slots) <= this.maxShells;
  }

  /** Index of the position in the table, or -1 when it has more than maxShells shells on the board. */
  indexOf(s: GameState): number {
    const t = boardShells(s.slots);
    if (t > this.maxShells) return -1;
    return (s.toMove === 0 ? 0 : this.perSide) + layerOffset(t) + rankSlots(s.slots);
  }

  /**
   * V for the position: future store gain of the side to move minus the opponent's,
   * with perfect play. Undefined when the position is not in the table or unsolved.
   */
  probe(s: GameState): number | undefined {
    const i = this.indexOf(s);
    if (i < 0) return undefined;
    const v = this.values[i] as number;
    return v === UNKNOWN ? undefined : v;
  }

  /** Final margin (mover minus opponent) under perfect play from here, or undefined. */
  perfectMargin(s: GameState): number | undefined {
    const v = this.probe(s);
    if (v === undefined) return undefined;
    const mine = s.toMove === 0 ? STORE_A : STORE_B;
    const theirs = s.toMove === 0 ? STORE_B : STORE_A;
    return (s.slots[mine] as number) - (s.slots[theirs] as number) + v;
  }

  /**
   * The value of every legal move, in move order (for hint mode and tests).
   * Undefined when the position is not covered or any child is unsolved.
   */
  moveValues(s: GameState): MoveValue[] | undefined {
    if (!this.covers(s)) return undefined;
    const out: MoveValue[] = [];
    for (const m of legalMoves(s)) {
      const v = moveValue(s, m, this.rules, (c) => this.probe(c));
      if (v === undefined) return undefined;
      out.push({ move: m, value: v });
    }
    return out;
  }

  /** All moves that achieve the position's value, in move order. Empty when the game is over. */
  bestMoves(s: GameState): number[] | undefined {
    const mv = this.moveValues(s);
    if (mv === undefined) return undefined;
    let best = -Infinity;
    for (const { value } of mv) if (value > best) best = value;
    return mv.filter((x) => x.value === best).map((x) => x.move);
  }

  /** FNV-1a over the raw values: a golden number the tests pin, like perft. */
  checksum(): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < this.values.length; i++) {
      h ^= (this.values[i] as number) & 0xff;
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }
}

/** Future gain difference for a finished game: just the end-of-game rule for houses. */
function terminalValue(s: GameState, rules: RuleConfig): number {
  const f = finalScore(s, rules);
  const futureA = f.a - (s.slots[STORE_A] as number);
  const futureB = f.b - (s.slots[STORE_B] as number);
  return s.toMove === 0 ? futureA - futureB : futureB - futureA;
}

/**
 * Value of one move from the mover's point of view: shells banked by the move,
 * plus the child's value, negated only when the turn passes to the opponent
 * (the same extra-turn rule as negamax, A4).
 */
function moveValue(
  s: GameState,
  move: number,
  rules: RuleConfig,
  lookup: (child: GameState) => number | undefined,
): number | undefined {
  const p: Player = s.toMove;
  const child = applyMove(s, move, rules).state;
  const v = child.over ? terminalValue(child, rules) : lookup(child);
  if (v === undefined) return undefined;
  const mine = p === 0 ? STORE_A : STORE_B;
  const theirs = p === 0 ? STORE_B : STORE_A;
  const banked =
    (child.slots[mine] as number) -
    (s.slots[mine] as number) -
    ((child.slots[theirs] as number) - (s.slots[theirs] as number));
  return banked + (child.toMove === p ? v : -v);
}

/** Solve every position with at most `maxShells` shells on the board. Deterministic; no I/O. */
export function generateTablebase(options: TablebaseOptions): Tablebase {
  const { maxShells } = options;
  const rules = options.rules ?? DEFAULT_RULES;
  const maxPasses = options.maxPasses ?? 1_000;
  if (!Number.isInteger(maxShells) || maxShells < 1 || maxShells > MAX_TABLEBASE_SHELLS)
    throw new RangeError(`maxShells must be an integer from 1 to ${MAX_TABLEBASE_SHELLS}`);
  if (!Number.isInteger(maxPasses) || maxPasses < 1)
    throw new RangeError('maxPasses must be a positive integer');

  const perSide = positionsPerSide(maxShells);
  const values = new Int8Array(2 * perSide).fill(UNKNOWN);
  const lookup = (c: GameState): number | undefined => {
    const t = boardShells(c.slots);
    const v = values[
      (c.toMove === 0 ? 0 : perSide) + layerOffset(t) + rankSlots(c.slots)
    ] as number;
    return v === UNKNOWN ? undefined : v;
  };

  const houses = new Array<number>(HOUSE_COUNT);
  const slots = new Array<number>(SLOT_COUNT).fill(0);
  let sameLayerMoves = 0;
  let maxPassesUsed = 0;

  /** Try to solve one position; true when its value is now known. */
  const solve = (side: Player, shells: number, rank: number, countEdges: boolean): boolean => {
    unrankHouses(shells, rank, houses);
    for (let h = 0; h < HOUSE_COUNT; h++) slots[HOUSE_SLOTS[h] as number] = houses[h] as number;
    // Park the shells that are off the board in A's store; stores don't change the value.
    slots[STORE_A] = TOTAL_SHELLS - shells;
    slots[STORE_B] = 0;
    const s = fromSlots(slots, side);
    const index = (side === 0 ? 0 : perSide) + layerOffset(shells) + rank;
    if (s.over) {
      values[index] = terminalValue(s, rules);
      return true;
    }
    let best = -Infinity;
    let known = true;
    for (const m of legalMoves(s)) {
      const v = moveValue(s, m, rules, lookup);
      if (countEdges && v === undefined) sameLayerMoves++;
      if (v === undefined) known = false;
      else if (v > best) best = v;
    }
    if (known) values[index] = best;
    return known;
  };

  for (let shells = 0; shells <= maxShells; shells++) {
    const size = layerSize(shells);
    let pending: number[] = [];
    for (let side = 0; side < 2; side++)
      for (let rank = 0; rank < size; rank++)
        if (!solve(side as Player, shells, rank, true)) pending.push(side * size + rank);
    let passes = 1;
    while (pending.length > 0 && passes < maxPasses) {
      const next = pending.filter((k) => !solve(k < size ? 0 : 1, shells, k % size, false));
      passes++;
      if (next.length === pending.length) break; // no progress: what's left is a cycle
      pending = next;
    }
    if (passes > maxPassesUsed) maxPassesUsed = passes;
  }

  let wins = 0;
  let draws = 0;
  let losses = 0;
  let unknown = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as number;
    if (v === UNKNOWN) unknown++;
    else if (v > 0) wins++;
    else if (v < 0) losses++;
    else draws++;
  }
  return new Tablebase(maxShells, rules, values, {
    positions: values.length,
    solved: values.length - unknown,
    unknown,
    wins,
    draws,
    losses,
    sameLayerMoves,
    maxPasses: maxPassesUsed,
  });
}

const cache = new Map<string, Tablebase>();

/**
 * Shared, lazily generated tables: every bot in a process (or Web Worker) that
 * asks for the same N and rules gets the same instance.
 */
export function getTablebase(maxShells: number, rules: RuleConfig = DEFAULT_RULES): Tablebase {
  const key = `${maxShells}|${rulesKey(rules)}`;
  let tb = cache.get(key);
  if (!tb) {
    tb = generateTablebase({ maxShells, rules });
    cache.set(key, tb);
  }
  return tb;
}
