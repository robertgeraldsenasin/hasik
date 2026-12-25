/**
 * Everything the replay viewer shows, worked out once from the move list: the
 * position after every move, the move log, who was ahead after each move, where
 * the lead changed hands, and the final result. Pure, so it is unit-tested.
 */
import {
  type GameState,
  type MoveResult,
  type Player,
  applyMove,
  finalScore,
  initialState,
  isLegalMove,
  storeOf,
} from '@hasik/engine';
import { type LogEntry, describeMove } from './notation';
import type { GameRecord } from './replay-code';

export interface ReplayModel {
  readonly record: GameRecord;
  /** positions[i] is the position before move i; positions[moves.length] is the end. */
  readonly positions: readonly GameState[];
  /** results[i] is what move i did. */
  readonly results: readonly MoveResult[];
  readonly log: readonly LogEntry[];
  /**
   * lead[i] = human's store minus the opponent's store in positions[i]. Stores only,
   * so the line doesn't jump at the end when the houses are counted.
   */
  readonly lead: readonly number[];
  /** Indices i (1..moves) where the lead changed hands from one player to the other. */
  readonly leadChanges: readonly number[];
  /** Set when the game was played to the end. */
  readonly final: {
    readonly you: number;
    readonly them: number;
    readonly outcome: 'win' | 'draw' | 'loss';
  } | null;
}

export function buildReplay(
  record: GameRecord,
  names: { readonly human: string; readonly opponent: string },
): ReplayModel | null {
  const positions: GameState[] = [initialState()];
  const results: MoveResult[] = [];
  const log: LogEntry[] = [];
  for (const m of record.moves) {
    const s = positions[positions.length - 1]!;
    if (s.over || !isLegalMove(s, m)) return null;
    const r = applyMove(s, m);
    results.push(r);
    log.push(
      describeMove(
        s.ply + 1,
        s.toMove,
        s.toMove === record.human ? names.human : names.opponent,
        m,
        r,
      ),
    );
    positions.push(r.state);
  }

  const them: Player = record.human === 0 ? 1 : 0;
  const lead = positions.map(
    (p) => (p.slots[storeOf(record.human)] as number) - (p.slots[storeOf(them)] as number),
  );
  const leadChanges: number[] = [];
  let leader = 0; // sign of the last non-zero lead
  for (let i = 1; i < lead.length; i++) {
    const sign = Math.sign(lead[i]!);
    if (sign !== 0 && leader !== 0 && sign !== leader) leadChanges.push(i);
    if (sign !== 0) leader = sign;
  }

  const end = positions[positions.length - 1]!;
  let final: ReplayModel['final'] = null;
  if (end.over) {
    const { a, b } = finalScore(end);
    const you = record.human === 0 ? a : b;
    const opp = record.human === 0 ? b : a;
    final = { you, them: opp, outcome: you > opp ? 'win' : you < opp ? 'loss' : 'draw' };
  }
  return { record, positions, results, log, lead, leadChanges, final };
}

/** The scale for a chart line: its largest swing, and never less than 4 shells. */
export const chartPeak = (...lines: readonly (readonly number[])[]): number =>
  Math.max(4, ...lines.flatMap((l) => l.map((v) => Math.abs(v))));

/**
 * Points for the lead chart: x from 0 to 1 across the game, y from 0 (human far
 * ahead) to 1 (opponent far ahead), 0.5 when level. Scaled to the largest lead.
 */
export function leadPath(
  lead: readonly number[],
  width: number,
  height: number,
  /** Largest value on the scale, to draw two lines on the same one. Default: this line's own. */
  scale?: number,
): string {
  if (lead.length === 0) return '';
  const peak = scale ?? chartPeak(lead);
  const n = Math.max(1, lead.length - 1);
  return lead
    .map((v, i) => {
      const x = (i / n) * width;
      const y = height / 2 - (Math.max(-peak, Math.min(peak, v)) / peak) * (height / 2 - 2);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}
