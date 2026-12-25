/**
 * Game review (ADR-0014): the grading rules, the summary, and a whole game
 * reviewed with the real search at a tiny budget.
 */
import { describe, expect, it } from 'vitest';
import {
  type GameState,
  type Player,
  applyMove,
  createRng,
  initialState,
  legalMoves,
} from '@hasik/engine';
import { chartPeak, leadPath } from '../src/game/replay-model';
import {
  CHANCE_SCALE,
  GRADE_LIMITS,
  GRADE_MARK,
  LOSS_CAP,
  type MoveReview,
  type ScoredMove,
  describeReview,
  evalLine,
  gradeMove,
  reviewGame,
  scoreToShells,
  summarize,
  winChance,
} from '../src/game/review';
import { analyzePosition } from '../src/worker/analyze';

const WIN = 100_000;
/** Options for player A: house i scores scores[i] (shells × 100). */
const opts = (...scores: number[]): ScoredMove[] => scores.map((score, move) => ({ move, score }));
const grade = (played: number, ...scores: number[]) => gradeMove(0, 0, played, opts(...scores))!;

function randomGame(seed: number, stopAt = Infinity) {
  const rng = createRng(seed);
  const positions: GameState[] = [initialState()];
  const moves: number[] = [];
  while (!positions.at(-1)!.over && moves.length < stopAt) {
    const s = positions.at(-1)!;
    const ms = legalMoves(s);
    const m = ms[rng.int(ms.length)]!;
    moves.push(m);
    positions.push(applyMove(s, m).state);
  }
  return { positions, moves };
}

/** The estimate (shells × 100) at which the mover's winning chance is p. */
const scoreFor = (p: number) => -CHANCE_SCALE * Math.log(1 / p - 1) * 100;

describe('winning chances', () => {
  it('is 50% when level, certain when proven, and symmetric', () => {
    expect(winChance(0)).toBe(0.5);
    expect(winChance(WIN + 1)).toBe(1);
    expect(winChance(-WIN - 40)).toBe(0);
    for (const s of [50, 800, 2500]) expect(winChance(s) + winChance(-s)).toBeCloseTo(1, 12);
    expect(winChance(CHANCE_SCALE * 100)).toBeCloseTo(0.731, 3);
  });
  it('rises with the score and never reaches certainty on an estimate', () => {
    const xs = [-6000, -900, -100, 0, 100, 900, 6000].map(winChance);
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeGreaterThan(xs[i - 1]!);
    expect(xs.at(-1)!).toBeLessThan(1);
    expect(xs[0]!).toBeGreaterThan(0);
  });
});

describe('grading one move', () => {
  it('calls the top move, and any move tied with it, best', () => {
    expect(grade(1, 100, 300, 300).grade).toBe('best');
    const tied = grade(2, 100, 300, 300);
    expect(tied.grade).toBe('best');
    expect(tied.best).toBe(2); // the played move is shown as the best, not a rival
    expect(tied.drop).toBe(0);
    expect(tied.loss).toBe(0);
  });

  it('grades by winning chances given up, at the documented limits', () => {
    // Best move is level (50%); the played one gives up `drop`.
    const at = (drop: number) => grade(1, 0, scoreFor(0.5 - drop));
    expect(at(GRADE_LIMITS.good - 0.005).grade).toBe('good');
    expect(at(GRADE_LIMITS.good + 0.005).grade).toBe('inaccuracy');
    expect(at(GRADE_LIMITS.inaccuracy - 0.005).grade).toBe('inaccuracy');
    expect(at(GRADE_LIMITS.inaccuracy + 0.005).grade).toBe('mistake');
    expect(at(GRADE_LIMITS.mistake - 0.005).grade).toBe('mistake');
    expect(at(GRADE_LIMITS.mistake + 0.005).grade).toBe('blunder');
    expect(at(0.2).drop).toBeCloseTo(0.2, 10);
  });

  it('judges the same ten shells by where the game stood', () => {
    const level = grade(1, 500, -500);
    expect(level.grade).toBe('blunder');
    expect(level.loss).toBeCloseTo(10);
    // Far ahead or far behind, ten shells change little.
    expect(grade(1, 4000, 3000).grade).toBe('good');
    expect(grade(1, -3000, -4000).grade).toBe('good');
  });

  it('caps the shells it puts into words', () => {
    const r = grade(1, 1500, -1500);
    expect(r.loss).toBe(LOSS_CAP);
    expect(r.grade).toBe('blunder');
    expect(describeReview(r)).toBe(`Blunder: house 1 was better by more than ${LOSS_CAP} shells.`);
  });

  it('flags a forced win that was let go', () => {
    const missed = grade(1, WIN + 6, 200);
    expect(missed.swing).toBe('missed-win');
    expect(missed.grade).toBe('blunder');
    expect(missed.loss).toBeNull();
    expect(describeReview(missed)).toBe('Blunder: house 1 won by force, by 6 shells.');
    // Still clearly winning, just not proven: nothing to announce.
    const fine = grade(1, WIN + 30, 3000);
    expect(fine.swing).toBeNull();
    expect(fine.grade).toBe('good');
  });

  it('flags a move that loses by force when the game could be held', () => {
    const r = grade(1, -300, -WIN - 8);
    expect(r.swing).toBe('into-loss');
    expect(r.grade).toBe('blunder');
    expect(describeReview(r)).toBe('Blunder: this loses by force. House 1 kept the game alive.');
  });

  it('does not cry blunder when the game was already lost', () => {
    // Losing heavily either way: the proven loss by 22 is barely worse than an estimate of -22.4.
    const lost = grade(1, -2240, -WIN - 22);
    expect(lost.swing).toBeNull();
    expect(lost.grade).toBe('inaccuracy');
    expect(describeReview(lost)).toBe('Inaccuracy: the engine preferred house 1.');
  });

  it('treats a smaller proven win, or a bigger proven loss, as good: the result is the same', () => {
    expect(grade(1, WIN + 30, WIN + 4).grade).toBe('good');
    expect(grade(1, -WIN - 4, -WIN - 30).grade).toBe('good');
    expect(grade(1, WIN + 30, WIN + 4).swing).toBeNull();
  });

  it('marks a forced move and says so', () => {
    const r = gradeMove(3, 1, 9, [{ move: 9, score: -500 }])!;
    expect(r.forced).toBe(true);
    expect(r.grade).toBe('best');
    expect(r.mover).toBe(1);
    expect(describeReview(r)).toBe('The only legal move.');
  });

  it('returns null when the played move was not scored', () => {
    expect(gradeMove(0, 0, 5, opts(1, 2))).toBeNull();
    expect(gradeMove(0, 0, 0, [])).toBeNull();
  });

  it('sorts the options best first and leaves the input alone', () => {
    const input = opts(100, 300, 200);
    const r = gradeMove(0, 0, 0, input)!;
    expect(r.options.map((o) => o.move)).toEqual([1, 2, 0]);
    expect(input.map((o) => o.move)).toEqual([0, 1, 2]);
  });
});

describe('wording', () => {
  it('reads a proven score as its margin and an estimate as shells', () => {
    expect(scoreToShells(WIN + 12)).toBe(12);
    expect(scoreToShells(-WIN - 3)).toBe(-3);
    expect(scoreToShells(250)).toBe(2.5);
  });

  it('gives each grade a sentence, and a mark only when something went wrong', () => {
    expect(describeReview(grade(0, 300, 100))).toMatch(/^Best move/);
    expect(describeReview(grade(1, 300, 250))).toBe(
      "Good move: close to the engine's choice, house 1.",
    );
    expect(describeReview(grade(1, 300, 0))).toBe(
      'Inaccuracy: house 1 was better by about 3 shells.',
    );
    expect(describeReview(grade(1, 500, 0))).toBe('Mistake: house 1 was better by about 5 shells.');
    expect(GRADE_MARK).toEqual({
      best: '',
      good: '',
      inaccuracy: '?!',
      mistake: '?',
      blunder: '??',
    });
  });
});

describe('summary', () => {
  const mk = (index: number, mover: Player, played: number, ...scores: number[]) =>
    gradeMove(index, mover, played, opts(...scores))!;
  const reviews: MoveReview[] = [
    mk(0, 0, 0, 500, 100), // A best
    mk(1, 0, 1, 500, 0), // A mistake: 65% -> 50% (extra turn: A again)
    mk(2, 1, 1, 0, -1500), // B blunder: 50% -> 13%
    mk(3, 0, 0, 100), // A forced
    mk(4, 1, 1, 200, -100), // B inaccuracy: 56% -> 47%
    mk(5, 0, 1, WIN + 4, 100), // A blunder: a forced win -> 53%
  ];

  it('counts per player, and never assumes the players alternate', () => {
    const s = summarize(reviews, 0);
    expect(s.human).toEqual({
      moves: 4,
      choices: 3,
      best: 1,
      inaccuracies: 0,
      mistakes: 1,
      blunders: 1,
      accuracy: 79, // gave up 0, 15 and 47 points of winning chance over three choices
    });
    expect(s.opponent).toMatchObject({ moves: 2, blunders: 1, inaccuracies: 1, accuracy: 77 });
    expect(summarize(reviews, 1).human).toEqual(s.opponent);
  });

  it('lists mistakes and blunders as key moments, in game order', () => {
    expect(summarize(reviews, 0).keyMoments).toEqual([1, 2, 5]);
  });

  it('picks the move that gave up the most winning chances as the costliest', () => {
    expect(summarize(reviews, 0).worst!.index).toBe(5);
    expect(summarize(reviews.slice(0, 5), 0).worst!.index).toBe(2);
  });

  it('has nothing to report for a perfect or empty game', () => {
    const perfect = summarize([reviews[0]!, reviews[3]!], 0);
    expect(perfect.worst).toBeNull();
    expect(perfect.keyMoments).toEqual([]);
    expect(summarize([], 0).human).toMatchObject({ moves: 0, accuracy: 100 });
    expect(perfect.human.accuracy).toBe(100);
  });
});

describe('the engine line on the chart', () => {
  it('is always from the human side, whoever is to move, and ends on the real result', () => {
    const { positions, moves } = randomGame(5, 12);
    const reviews = moves.map((m, i) =>
      gradeMove(
        i,
        positions[i]!.toMove,
        m,
        legalMoves(positions[i]!).map((move) => ({ move, score: 700 })),
      )!,
    );
    const forA = evalLine(reviews, positions, 0, 9);
    const forB = evalLine(reviews, positions, 1, -9);
    expect(forA.length).toBe(moves.length + 1);
    positions.slice(0, moves.length).forEach((p, i) => {
      expect(forA[i]).toBe(p.toMove === 0 ? 7 : -7);
      expect(forB[i]).toBe(0 - forA[i]!);
    });
    expect(forA.at(-1)).toBe(9);
    expect(evalLine(reviews, positions, 0, null).length).toBe(moves.length);
  });

  it('shares one scale between two lines and clamps to it', () => {
    expect(chartPeak([1, -2], [30])).toBe(30);
    expect(chartPeak([])).toBe(4);
    const d = leadPath([0, 100, -100], 100, 40, 10);
    expect(d).toBe('M0.0 20.0 L50.0 2.0 L100.0 38.0');
  });
});

describe('reviewing a whole game', () => {
  const { positions, moves } = randomGame(7, 14);
  const analyze = (p: GameState) =>
    Promise.resolve(analyzePosition(p, 'minimax:nodes=300', 1).moves);

  it('grades every move with the real search, in order, the same way every time', async () => {
    const seen: number[] = [];
    const a = await reviewGame(positions, moves, analyze, (r, done, total) => {
      seen.push(done);
      expect(total).toBe(moves.length);
      expect(r.index).toBe(done - 1);
    });
    expect(seen).toEqual(moves.map((_, i) => i + 1));
    a.forEach((r, i) => {
      expect(r.played).toBe(moves[i]);
      expect(r.mover).toBe(positions[i]!.toMove);
      expect(r.options.map((o) => o.move).sort((x, y) => x - y)).toEqual(legalMoves(positions[i]!));
      expect(r.bestScore).toBe(r.options[0]!.score);
      expect(r.playedScore).toBeLessThanOrEqual(r.bestScore);
    });
    const b = await reviewGame(positions, moves, analyze);
    expect(b).toEqual(a);
  });

  it('fails clearly when the analysis fails or skips the played move', async () => {
    await expect(
      reviewGame(positions, moves, () => Promise.reject(new Error('worker died'))),
    ).rejects.toThrow('worker died');
    await expect(reviewGame(positions, moves, () => Promise.resolve([]))).rejects.toThrow(
      'did not score move 1',
    );
    await expect(reviewGame(positions.slice(0, 2), moves, analyze)).rejects.toThrow(
      'no position for move 3',
    );
  });

  it('returns nothing for a game with no moves', async () => {
    expect(await reviewGame([initialState()], [], analyze)).toEqual([]);
  });
});
