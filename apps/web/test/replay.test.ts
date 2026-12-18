/**
 * Replay links, the replay model, the last-game store and board fitting
 * (ADR-0012). Links come from strangers, so most of these are about rejecting
 * anything that isn't a legal game.
 */
import { describe, expect, it } from 'vitest';
import {
  type GameState,
  type Player,
  applyMove,
  createRng,
  finalScore,
  initialState,
  legalMoves,
} from '@hasik/engine';
import { MIN_LANDSCAPE_HEIGHT, MIN_PORTRAIT_HEIGHT, fitBoard } from '../src/board/fit';
import { OPPONENT_IDS } from '../src/game/opponents';
import {
  MAX_REPLAY_MOVES,
  REPLAY_OPPONENTS,
  decodeReplay,
  encodeReplay,
  replayUrl,
} from '../src/game/replay-code';
import { buildReplay, leadPath } from '../src/game/replay-model';
import { parseLastGame } from '../src/game/save';

/** A random legal game, played to the end unless `stopAt` is given. */
function randomGame(seed: number, stopAt = Infinity): { moves: number[]; end: GameState } {
  const rng = createRng(seed);
  let s = initialState();
  const moves: number[] = [];
  while (!s.over && moves.length < stopAt) {
    const ms = legalMoves(s);
    const m = ms[rng.int(ms.length)]!;
    moves.push(m);
    s = applyMove(s, m).state;
  }
  return { moves, end: s };
}

describe('replay links', () => {
  it('round-trip every game exactly, for every opponent and side', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const { moves } = randomGame(seed, seed % 5 === 0 ? 17 : Infinity);
      const opponentId = REPLAY_OPPONENTS[seed % REPLAY_OPPONENTS.length]!;
      const human = (seed % 2) as Player;
      const code = encodeReplay({ opponentId, human, moves });
      expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
      const back = decodeReplay(code)!;
      expect(back.moves).toEqual(moves);
      expect(back.opponentId).toBe(opponentId);
      expect(back.human).toBe(human);
      expect(back.positions.length).toBe(moves.length + 1);
    }
  });

  it('are short: about one character per two moves', () => {
    const { moves } = randomGame(3);
    const code = encodeReplay({ opponentId: 'level-3', human: 0, moves });
    expect(code.length).toBe(3 + Math.ceil(moves.length / 2));
  });

  it('cover every opponent the player can pick, in a fixed order', () => {
    for (const id of OPPONENT_IDS) expect(REPLAY_OPPONENTS).toContain(id);
    expect(REPLAY_OPPONENTS.slice(0, 6)).toEqual([
      'level-1',
      'level-2',
      'level-3',
      'level-4',
      'level-5',
      'mcts',
    ]);
  });

  it('encode an empty game and an odd number of moves', () => {
    expect(decodeReplay(encodeReplay({ opponentId: 'mcts', human: 1, moves: [] }))!.moves).toEqual(
      [],
    );
    const { moves } = randomGame(9, 3);
    expect(decodeReplay(encodeReplay({ opponentId: 'level-1', human: 0, moves }))!.moves).toEqual(
      moves,
    );
  });

  it('reject anything malformed, tampered with or illegal', () => {
    const { moves } = randomGame(4);
    const good = encodeReplay({ opponentId: 'level-2', human: 0, moves });
    const bad = [
      '',
      '1',
      '1C',
      `2${good.slice(1)}`, // unknown version
      `1~${good.slice(2)}`, // not in the alphabet
      `1_${good.slice(2)}`, // opponent index out of range
      `1C2${good.slice(3)}`, // side must be 0 or 1
      `${good.slice(0, 3)}!${good.slice(4)}`,
      `${good}A`, // moves after the game is over
      `1C0${'y'}A`, // odd-move marker in the middle
      `1C0${'1'.repeat(MAX_REPLAY_MOVES)}`, // far too long
    ];
    for (const code of bad) expect(decodeReplay(code)).toBeNull();
    // A move from an empty house is illegal: B's house 1 is empty after A1 ... at some point.
    let illegal = 0;
    for (let c = 0; c < 49; c++) {
      const code = `1C0${'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvw'[c]!.repeat(40)}`;
      if (decodeReplay(code) === null) illegal++;
    }
    expect(illegal).toBeGreaterThan(40);
  });

  it('refuse to encode an opponent that has no code', () => {
    expect(() => encodeReplay({ opponentId: 'nobody', human: 0, moves: [] })).toThrow(RangeError);
  });

  it('build a link on whatever address the site is served from', () => {
    const url = replayUrl(
      { opponentId: 'level-3', human: 0, moves: [2] },
      'https://example.org/hasik/?level=2#/play',
    );
    expect(url).toBe('https://example.org/hasik/?level=2#/replay/1C0z');
  });
});

describe('replay model', () => {
  it('replays to the same final score as the engine and logs every move', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { moves, end } = randomGame(seed);
      const human = (seed % 2) as Player;
      const m = buildReplay(
        { opponentId: 'level-3', human, moves },
        { human: 'You', opponent: 'Matalino' },
      )!;
      expect(m.log.length).toBe(moves.length);
      expect(m.lead.length).toBe(moves.length + 1);
      const { a, b } = finalScore(end);
      expect(m.final).toEqual({
        you: human === 0 ? a : b,
        them: human === 0 ? b : a,
        outcome:
          (human === 0 ? a : b) > (human === 0 ? b : a)
            ? 'win'
            : (human === 0 ? a : b) < (human === 0 ? b : a)
              ? 'loss'
              : 'draw',
      });
      expect(m.log.every((e) => e.who === (e.mover === human ? 'You' : 'Matalino'))).toBe(true);
    }
  });

  it('marks exactly the moves where the lead changed hands', () => {
    const { moves } = randomGame(11);
    const m = buildReplay(
      { opponentId: 'level-1', human: 0, moves },
      { human: 'P', opponent: 'B' },
    )!;
    let leader = 0;
    const expected: number[] = [];
    m.lead.forEach((v, i) => {
      const s = Math.sign(v);
      if (i > 0 && s !== 0 && leader !== 0 && s !== leader) expected.push(i);
      if (s !== 0) leader = s;
    });
    expect(m.leadChanges).toEqual(expected);
    expect(m.lead[0]).toBe(0);
  });

  it('leaves the result empty for an unfinished game and rejects illegal ones', () => {
    const { moves } = randomGame(5, 10);
    expect(
      buildReplay({ opponentId: 'level-1', human: 0, moves }, { human: 'P', opponent: 'B' })!.final,
    ).toBeNull();
    expect(
      buildReplay({ opponentId: 'level-1', human: 0, moves: [8] }, { human: 'P', opponent: 'B' }),
    ).toBeNull();
  });

  it('draws a lead line that stays inside the chart', () => {
    const d = leadPath([0, 5, -12, 30, 2], 100, 40);
    expect(d.startsWith('M0.0 20.0')).toBe(true);
    for (const [, y] of d.matchAll(/[ML][\d.]+ ([\d.-]+)/g)) {
      expect(Number(y)).toBeGreaterThanOrEqual(0);
      expect(Number(y)).toBeLessThanOrEqual(40);
    }
    expect(leadPath([], 100, 40)).toBe('');
  });
});

describe('last game on this device', () => {
  const { moves } = randomGame(8);
  const ok = { v: 1, opponentId: 'level-2', human: 1, moves, assisted: false, finishedAt: 1 };

  it('keeps a finished, legal game', () => {
    expect(parseLastGame(JSON.stringify(ok), OPPONENT_IDS)).toEqual(ok);
  });

  it('drops anything unfinished, illegal or malformed', () => {
    const bad = [
      null,
      'not json',
      JSON.stringify({ ...ok, v: 2 }),
      JSON.stringify({ ...ok, opponentId: 'nobody' }),
      JSON.stringify({ ...ok, human: 2 }),
      JSON.stringify({ ...ok, moves: moves.slice(0, 5) }), // not finished
      JSON.stringify({ ...ok, moves: [8, ...moves] }), // illegal first move
      JSON.stringify({ ...ok, finishedAt: -1 }),
      JSON.stringify({ ...ok, finishedAt: 'yesterday' }),
    ];
    for (const text of bad) expect(parseLastGame(text, OPPONENT_IDS)).toBeNull();
  });
});

describe('fitting the board to the screen', () => {
  it('stands the board up on a phone and leaves room for everything else', () => {
    const f = fitBoard({
      wrapWidth: 370,
      viewportWidth: 390,
      viewportHeight: 844,
      reserved: 380,
      side: false,
    });
    expect(f).toEqual({ orientation: 'portrait', width: 370, maxHeight: 464 });
  });

  it('never squeezes the pits below a fingertip; the page scrolls instead', () => {
    expect(
      fitBoard({
        wrapWidth: 340,
        viewportWidth: 360,
        viewportHeight: 640,
        reserved: 400,
        side: false,
      }).maxHeight,
    ).toBe(MIN_PORTRAIT_HEIGHT);
    expect(
      fitBoard({
        wrapWidth: 560,
        viewportWidth: 844,
        viewportHeight: 390,
        reserved: 300,
        side: true,
      }).maxHeight,
    ).toBe(MIN_LANDSCAPE_HEIGHT);
  });

  it('keeps landscape on tablets, desktops and phones on their side', () => {
    for (const [w, vw, vh, side] of [
      [760, 820, 1180, false],
      [1000, 1440, 900, false],
      [540, 844, 390, true],
    ] as const) {
      const f = fitBoard({
        wrapWidth: w,
        viewportWidth: vw,
        viewportHeight: vh,
        reserved: 100,
        side,
      });
      expect(f.orientation).toBe('landscape');
      expect(f.width).toBe(Math.min(w, 1000));
    }
  });
});
