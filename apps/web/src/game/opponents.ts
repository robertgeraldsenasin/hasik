/**
 * The opponents a player can pick, shared by the play page and the replay viewer.
 * Ids are stored in saved games and records, so they never change.
 */
import { LEVELS, MCTS_OPPONENT } from '@hasik/bots';

export interface Opponent {
  readonly id: string;
  readonly name: string;
  /** English gloss of the Tagalog name. */
  readonly meaning: string;
  readonly tier: string;
  readonly spec: string;
  readonly blurb: string;
  /** Difficulty 1-5; 0 for the bonus opponent. */
  readonly pips: number;
}

const MEANING: Readonly<Record<number, string>> = {
  1: 'the beginner',
  2: 'the greedy one',
  3: 'the clever one',
  4: 'the expert',
  5: 'the king',
};

export const OPPONENTS: readonly Opponent[] = [
  ...LEVELS.map((l) => ({
    id: `level-${l.level}`,
    name: l.name,
    meaning: MEANING[l.level] ?? '',
    tier: `Level ${l.level}`,
    spec: l.spec,
    blurb: l.blurb,
    pips: l.level,
  })),
  {
    id: 'mcts',
    name: MCTS_OPPONENT.name,
    meaning: 'a different kind of AI',
    tier: 'Bonus',
    spec: MCTS_OPPONENT.spec,
    blurb: MCTS_OPPONENT.blurb,
    pips: 0,
  },
];
export const OPPONENT_IDS = OPPONENTS.map((o) => o.id);

export const opponentById = (id: string): Opponent | undefined =>
  OPPONENTS.find((o) => o.id === id);

/**
 * The search behind Hint and the game review: every legal move searched with
 * this fixed budget. One spec for both, so a hint during a game and the review
 * afterwards always agree, and the same position always gets the same scores.
 */
export const ANALYSIS_SPEC = 'minimax:nodes=30000';
