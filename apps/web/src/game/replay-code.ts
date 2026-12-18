/**
 * Replay links: a whole game in a short, URL-safe string, so a replay can be
 * shared without a server (ADR-0012).
 *
 *   1 L 0 <moves...>
 *   │ │ │
 *   │ │ └ who sowed first in the human's seat: 0 = A, 1 = B
 *   │ └── opponent, as an index into REPLAY_OPPONENTS
 *   └──── format version
 *
 * Each move is the house within the mover's own row (0-6). Two moves share one
 * character (7 × 7 = 49 values); an odd last move uses values 49-55. A typical
 * game of 60-90 moves is a 35-50 character code.
 *
 * Links are untrusted input. decodeReplay rejects anything malformed and replays
 * every move through the engine, so an edited link can only ever show a legal game.
 */
import { type GameState, type Player, applyMove, initialState, isLegalMove } from '@hasik/engine';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const VALUE = new Map([...ALPHABET].map((c, i) => [c, i]));
export const REPLAY_VERSION = '1';
/** The longest game a link may carry, in moves (the same cap as saved games). */
export const MAX_REPLAY_MOVES = 2000;

/**
 * Opponent ids in link order. Append only: an existing link must always name the
 * same opponent, whatever happens to the opponent list in the UI.
 */
export const REPLAY_OPPONENTS: readonly string[] = [
  'level-1',
  'level-2',
  'level-3',
  'level-4',
  'level-5',
  'mcts',
];

export interface GameRecord {
  readonly opponentId: string;
  readonly human: Player;
  /** Absolute engine moves: houses 0-6 for A, 8-14 for B. */
  readonly moves: readonly number[];
}

export interface DecodedReplay extends GameRecord {
  /** positions[i] is the position before moves[i]; the last one is after the game. */
  readonly positions: readonly GameState[];
}

/** The house within the mover's row: 0-6 for both players. */
const rowHouse = (move: number) => (move < 7 ? move : move - 8);

export function encodeReplay(g: GameRecord): string {
  const opp = REPLAY_OPPONENTS.indexOf(g.opponentId);
  if (opp < 0) throw new RangeError(`no replay code for opponent "${g.opponentId}"`);
  if (g.moves.length > MAX_REPLAY_MOVES) throw new RangeError('game too long for a replay link');
  let out = REPLAY_VERSION + ALPHABET[opp]! + String(g.human);
  const rel = g.moves.map(rowHouse);
  for (let i = 0; i + 1 < rel.length; i += 2) out += ALPHABET[rel[i]! * 7 + rel[i + 1]!]!;
  if (rel.length % 2 === 1) out += ALPHABET[49 + rel[rel.length - 1]!]!;
  return out;
}

/** Parse and validate a code. Returns null for anything that isn't a legal game. */
export function decodeReplay(code: string): DecodedReplay | null {
  if (typeof code !== 'string' || code.length < 3) return null;
  if (code.length > 3 + Math.ceil(MAX_REPLAY_MOVES / 2)) return null;
  if (code[0] !== REPLAY_VERSION) return null;
  const opp = VALUE.get(code[1]!);
  if (opp === undefined || opp >= REPLAY_OPPONENTS.length) return null;
  if (code[2] !== '0' && code[2] !== '1') return null;
  const human: Player = code[2] === '0' ? 0 : 1;

  const rel: number[] = [];
  for (let i = 3; i < code.length; i++) {
    const v = VALUE.get(code[i]!);
    if (v === undefined) return null;
    if (v < 49) rel.push(Math.floor(v / 7), v % 7);
    else if (v < 56 && i === code.length - 1) rel.push(v - 49);
    else return null;
  }

  const positions: GameState[] = [initialState()];
  const moves: number[] = [];
  for (const h of rel) {
    const s = positions[positions.length - 1]!;
    if (s.over) return null; // moves after the end
    const move = s.toMove === 0 ? h : h + 8;
    if (!isLegalMove(s, move)) return null;
    moves.push(move);
    positions.push(applyMove(s, move).state);
  }
  return { opponentId: REPLAY_OPPONENTS[opp]!, human, moves, positions };
}

/** The shareable URL for a game: the site's address plus `#/replay/<code>`. */
export function replayUrl(g: GameRecord, pageUrl: string): string {
  const base = pageUrl.split('#')[0]!;
  return `${base}#/replay/${encodeReplay(g)}`;
}
