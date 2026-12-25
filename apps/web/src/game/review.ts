/**
 * Game review (ADR-0014): grade every move of a finished game against what the
 * engine would have played. Pure: the scores come in from outside (the bot
 * worker scores every legal move of a position, as in hint mode), so the grading
 * rules are unit-tested without a search.
 *
 * Scores are the engine's, from the mover's point of view: "shells × 100" for an
 * estimate, ±(100,000 + margin) when the result is proven (bots/search/eval.ts).
 */
import type { GameState, Player } from '@hasik/engine';
import { houseNumber } from './notation';

export type Grade = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

/** One legal move and its score for the player choosing it. */
export interface ScoredMove {
  readonly move: number;
  readonly score: number;
}

export interface MoveReview {
  /** 0-based index of the move in the game. */
  readonly index: number;
  readonly mover: Player;
  readonly played: number;
  readonly playedScore: number;
  /** The engine's first choice (the played move when that was among the best). */
  readonly best: number;
  readonly bestScore: number;
  readonly grade: Grade;
  /** Winning chances given up compared with the best move, 0 to 1. Decides the grade. */
  readonly drop: number;
  /** Shells given up (0 to LOSS_CAP), for the wording; null when a proven result changed. */
  readonly loss: number | null;
  /** Set when the move changed a proven result. */
  readonly swing: 'missed-win' | 'into-loss' | null;
  /** Only one legal move: nothing to choose, nothing to grade. */
  readonly forced: boolean;
  /** Every legal move with its score, best first (for the chips on the board). */
  readonly options: readonly ScoredMove[];
}

const WIN = 100_000;
const proven = (score: number) => Math.abs(score) >= WIN;
/** A score as a final margin in shells: the proven margin, or the engine's estimate. */
export const scoreToShells = (score: number): number =>
  proven(score) ? Math.sign(score) * (Math.abs(score) - WIN) : score / 100;

/**
 * How many shells of estimated margin make the win about 73% likely. Sungka is
 * swingy (one relay can move 20 shells), so the curve is wide. A chosen
 * constant, not a fitted one; ADR-0014 says how to calibrate it from arena games.
 */
export const CHANCE_SCALE = 8;

/**
 * The mover's chance of winning for a score, 0 to 1: 1 or 0 when the result is
 * proven, otherwise a logistic curve over the estimated margin. Grading on this
 * instead of on shells means a swing in a game that is already decided counts
 * for little, as on chess sites.
 */
export function winChance(score: number): number {
  if (score >= WIN) return 1;
  if (score <= -WIN) return 0;
  return 1 / (1 + Math.exp(-scoreToShells(score) / CHANCE_SCALE));
}

/** Winning chances given up, at most, for each grade. Above the last one: blunder. */
export const GRADE_LIMITS = { good: 0.05, inaccuracy: 0.12, mistake: 0.25 } as const;
/**
 * Shell losses are capped here when put into words. The estimate is a heuristic,
 * and far from level it stops being a believable margin.
 */
export const LOSS_CAP = 20;

/**
 * Grade one move. `options` are all legal moves of the position with their
 * scores (any order). Returns null when the played move isn't among them.
 */
export function gradeMove(
  index: number,
  mover: Player,
  played: number,
  options: readonly ScoredMove[],
): MoveReview | null {
  const sorted = [...options].sort((a, b) => b.score - a.score || a.move - b.move);
  const mine = sorted.find((o) => o.move === played);
  const top = sorted[0];
  if (!mine || !top) return null;
  const forced = sorted.length === 1;
  // The played move counts as best when it ties the top score.
  const isBest = mine.score === top.score;
  const best = isBest ? mine : top;
  const drop = isBest ? 0 : winChance(top.score) - winChance(mine.score);

  let grade: Grade;
  if (isBest) grade = 'best';
  else if (drop <= GRADE_LIMITS.good) grade = 'good';
  else if (drop <= GRADE_LIMITS.inaccuracy) grade = 'inaccuracy';
  else if (drop <= GRADE_LIMITS.mistake) grade = 'mistake';
  else grade = 'blunder';

  // What to say about it: a changed result if one was proven, otherwise shells.
  let swing: MoveReview['swing'] = null;
  let loss: number | null = null;
  // A changed result is only worth announcing when it really cost something.
  const costly = drop > GRADE_LIMITS.inaccuracy;
  if (costly && top.score >= WIN && mine.score < WIN) swing = 'missed-win';
  else if (costly && mine.score <= -WIN && top.score > -WIN) swing = 'into-loss';
  else loss = Math.min(LOSS_CAP, Math.max(0, scoreToShells(top.score) - scoreToShells(mine.score)));

  return {
    index,
    mover,
    played,
    playedScore: mine.score,
    best: best.move,
    bestScore: best.score,
    grade,
    drop,
    loss,
    swing,
    forced,
    options: sorted,
  };
}

export interface SideSummary {
  readonly moves: number;
  /** Moves where there was a choice. */
  readonly choices: number;
  readonly best: number;
  readonly inaccuracies: number;
  readonly mistakes: number;
  readonly blunders: number;
  /** 0-100: 100 minus the average winning chances given up per move with a choice. */
  readonly accuracy: number;
}

export interface ReviewSummary {
  readonly human: SideSummary;
  readonly opponent: SideSummary;
  /** Indices of the moves worth stopping at (mistakes and blunders), in game order. */
  readonly keyMoments: readonly number[];
  /** The move that gave up the most winning chances, if any move gave up any. */
  readonly worst: MoveReview | null;
}

export function summarize(reviews: readonly MoveReview[], human: Player): ReviewSummary {
  const side = (p: Player): SideSummary => {
    const mine = reviews.filter((r) => r.mover === p);
    const count = (g: Grade) => mine.filter((r) => r.grade === g).length;
    return {
      moves: mine.length,
      choices: mine.filter((r) => !r.forced).length,
      best: mine.filter((r) => r.grade === 'best' && !r.forced).length,
      inaccuracies: count('inaccuracy'),
      mistakes: count('mistake'),
      blunders: count('blunder'),
      accuracy: (() => {
        const counted = mine.filter((r) => !r.forced);
        if (counted.length === 0) return 100;
        const total = counted.reduce((sum, r) => sum + r.drop, 0);
        return Math.round(100 * (1 - total / counted.length));
      })(),
    };
  };
  const key = reviews.filter((r) => r.grade === 'mistake' || r.grade === 'blunder');
  let worst: MoveReview | null = null;
  for (const r of reviews) if (r.drop > 0 && (!worst || r.drop > worst.drop)) worst = r;
  return {
    human: side(human),
    opponent: side(human === 0 ? 1 : 0),
    keyMoments: key.map((r) => r.index),
    worst,
  };
}

const GRADE_WORD: Readonly<Record<Grade, string>> = {
  best: 'Best move',
  good: 'Good move',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
};
/** Chess-style marks for the move list. Shape differs per grade, not only colour. */
export const GRADE_MARK: Readonly<Record<Grade, string>> = {
  best: '',
  good: '',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
};

const shells = (x: number) => {
  const r = Math.round(x * 10) / 10;
  return `${r} shell${r === 1 ? '' : 's'}`;
};

/** One sentence about a move, for the status line and the badge's label. */
export function describeReview(r: MoveReview): string {
  if (r.forced) return 'The only legal move.';
  if (r.grade === 'best') return 'Best move: the engine would have played the same.';
  const better = `house ${houseNumber(r.best)}`;
  if (r.swing === 'missed-win')
    return `${GRADE_WORD[r.grade]}: ${better} won by force, by ${shells(scoreToShells(r.bestScore))}.`;
  if (r.swing === 'into-loss')
    return `${GRADE_WORD[r.grade]}: this loses by force. ${better[0]!.toUpperCase()}${better.slice(1)} kept the game alive.`;
  if (r.grade === 'good') return `Good move: close to the engine's choice, ${better}.`;
  if ((r.loss ?? 0) >= LOSS_CAP)
    return `${GRADE_WORD[r.grade]}: ${better} was better by more than ${LOSS_CAP} shells.`;
  if ((r.loss ?? 0) >= 0.5)
    return `${GRADE_WORD[r.grade]}: ${better} was better by about ${shells(r.loss ?? 0)}.`;
  return `${GRADE_WORD[r.grade]}: the engine preferred ${better}.`;
}

/**
 * Review a whole game. `analyze` scores every legal move of a position (the bot
 * worker in the app, a stub in tests). Positions are reviewed in game order and
 * `onMove` is called after each, so the page can fill in as it goes. Rejects if
 * the analysis fails or doesn't include the move that was played.
 */
export async function reviewGame(
  positions: readonly GameState[],
  moves: readonly number[],
  analyze: (position: GameState, index: number) => Promise<readonly ScoredMove[]>,
  onMove?: (review: MoveReview, done: number, total: number) => void,
): Promise<MoveReview[]> {
  const out: MoveReview[] = [];
  for (let i = 0; i < moves.length; i++) {
    const p = positions[i];
    if (!p) throw new Error(`no position for move ${i + 1}`);
    const r = gradeMove(i, p.toMove, moves[i]!, await analyze(p, i));
    if (!r) throw new Error(`the engine did not score move ${i + 1}`);
    out.push(r);
    onMove?.(r, i + 1, moves.length);
  }
  return out;
}

/**
 * The engine's view of the whole game for the chart: the expected final margin
 * for `human` (in shells) in every position, the last one being the real result.
 * `positions[i]` goes with `reviews[i]`; `finalMargin` is human minus opponent.
 */
export function evalLine(
  reviews: readonly MoveReview[],
  positions: readonly GameState[],
  human: Player,
  finalMargin: number | null,
): number[] {
  const line = reviews.map((r) => {
    const v = scoreToShells(r.bestScore);
    return positions[r.index]!.toMove === human ? v : 0 - v;
  });
  if (finalMargin !== null) line.push(finalMargin);
  return line;
}
