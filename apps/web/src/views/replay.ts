/**
 * Replay viewer (ADR-0012): watch a finished game again, move by move, on the
 * same animated board as play.
 *
 *   #/replay          the last game finished on this device
 *   #/replay/<code>   a shared game (game/replay-code.ts)
 *
 * Stepping forward animates the move; stepping back, scrubbing or clicking a
 * move in the list jumps straight to that position. Every animation carries a
 * token, like the play page, so jumping in the middle of one cancels it cleanly.
 */
import { applyMoveTraced, encodePosition, initialState } from '@hasik/engine';
import { createSound } from '../audio/sound';
import { fitBoard, measureReserved } from '../board/fit';
import { SPEEDS, SPEED_SCALE, type Speed } from '../board/pacing';
import { BoardScene } from '../board/scene';
import { ANALYSIS_SPEC, OPPONENTS, OPPONENT_IDS, opponentById } from '../game/opponents';
import { houseNumber, shortScore, sideLetter } from '../game/notation';
import { type GameRecord, decodeReplay, encodeReplay, replayUrl } from '../game/replay-code';
import { type ReplayModel, buildReplay, chartPeak, leadPath } from '../game/replay-model';
import {
  GRADE_MARK,
  type MoveReview,
  describeReview,
  evalLine,
  reviewGame,
  summarize,
} from '../game/review';
import { KEYS, parseLastGame, parseSettings, store } from '../game/save';
import { createWakeLock, shareOrCopy, vibrate } from '../ui/device';
import { ICONS, emblem, youMark } from '../ui/icons';
import { BotWorkerClient, CancelledError } from '../worker/client';

const CHART_W = 1000;
const CHART_H = 56;
/** Finished reviews, kept while the app is open: coming back to a replay doesn't redo the work. */
const reviewCache = new Map<string, MoveReview[]>();

const SPEED_LABEL: Readonly<Record<Speed, string>> = {
  slow: 'Slow',
  normal: 'Normal',
  fast: 'Fast',
  instant: 'Instant',
};
const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const reducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Where the game comes from: this device's last game, or a shared link. */
function loadGame(
  code: string | undefined,
): { record: GameRecord; own: boolean } | 'broken' | null {
  if (code) {
    const d = decodeReplay(code);
    return d ? { record: d, own: false } : 'broken';
  }
  const last = parseLastGame(store.get(KEYS.last), OPPONENT_IDS);
  return last ? { record: last, own: true } : null;
}

export function mountReplay(root: HTMLElement, code?: string): () => void {
  const loaded = loadGame(code);
  if (loaded === null || loaded === 'broken') {
    root.innerHTML = `<section class="prose replay-empty" data-testid="replay-empty">
      <h1>${loaded === 'broken' ? 'This replay link doesn’t work' : 'No game to replay yet'}</h1>
      <p>${
        loaded === 'broken'
          ? 'It may have been cut off when it was copied. Ask for the link again, or play a game of your own.'
          : 'Finish a game and it will be waiting here, ready to watch again or share.'
      }</p>
      <p><a class="btn primary" href="#/play">Play a game</a></p>
    </section>`;
    return () => {};
  }

  const { record, own } = loaded;
  const opp = opponentById(record.opponentId) ?? OPPONENTS[0]!;
  const humanName = own ? 'You' : 'Player';
  const model = buildReplay(record, { human: humanName, opponent: opp.name })!;
  const n = record.moves.length;

  const defaults = {
    opponentId: opp.id,
    human: record.human,
    speed: 'normal',
    sound: true,
    seenHelp: true,
    view: 'tilt' as const,
    oneTap: false,
    haptics: true,
  };
  const settings = parseSettings(store.get(KEYS.settings), defaults, OPPONENT_IDS, [...SPEEDS]);

  root.innerHTML = template(model, opp.id, opp.name, humanName, own);
  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const canvas = $<HTMLCanvasElement>('board');
  const scene = new BoardScene(canvas);
  const sound = createSound(settings.sound);
  const wake = createWakeLock();
  const wrap = $('board-wrap');
  const stage = $('board-stage');
  const scrub = $<HTMLInputElement>('scrub');
  scene.reducedMotion = reducedMotion();
  scene.view = settings.view;
  scene.human = record.human;
  scene.onLand = (kind, step) => sound.land(kind, step);
  scene.onScoop = (relay) => sound.scoop(relay);
  scene.onCapture = (k) => {
    sound.capture(k);
    vibrate('capture', settings.haptics);
  };
  scene.onCounts = (counts) => showScores(counts);

  let index = 0; // moves shown so far
  let token = 0;
  let playing = false;
  let speed: Speed = (SPEEDS as readonly string[]).includes(settings.speed)
    ? (settings.speed as Speed)
    : 'normal';
  if (speed === 'instant') speed = 'fast';
  const them = record.human === 0 ? 1 : 0;

  function showScores(counts: readonly number[]) {
    $('score-you').textContent = String(counts[record.human === 0 ? 7 : 15]);
    $('score-bot').textContent = String(counts[them === 0 ? 7 : 15]);
  }

  function render() {
    const s = model.positions[index]!;
    scrub.value = String(index);
    scrub.setAttribute('aria-valuetext', index === 0 ? 'Start' : `After move ${index} of ${n}`);
    root.style.setProperty('--at', n === 0 ? '0' : String(index / n));
    $('counter').textContent = `${index} / ${n}`;
    const last = index > 0 ? model.log[index - 1]! : null;
    const statusEl = $('status');
    if (index === 0) {
      const first = record.human === 0 ? humanName : opp.name;
      statusEl.textContent = `Start of the game. ${first} sow${first === 'You' ? '' : 's'} first.`;
    } else if (index === n && model.final) {
      const f = model.final;
      const who =
        f.outcome === 'draw'
          ? 'A draw'
          : f.outcome === 'win'
            ? `${humanName === 'You' ? 'You win' : 'Player wins'}`
            : `${opp.name} wins`;
      statusEl.textContent = `${who}, ${f.you}–${f.them}. Shells left in a row go to that row's owner.`;
    } else if (last) {
      statusEl.textContent = `Move ${index} of ${n}: ${last.who}, ${last.text.replaceAll(' · ', ', ')}.`;
    }
    $('near-state').textContent = !s.over && s.toMove === record.human ? 'To move' : '';
    $('far-state').textContent = !s.over && s.toMove === them ? 'To move' : '';
    root
      .querySelector('.seat-near')!
      .classList.toggle('turn', !s.over && s.toMove === record.human);
    root.querySelector('.seat-far')!.classList.toggle('turn', !s.over && s.toMove === them);
    root.querySelectorAll<HTMLElement>('#replay-log li').forEach((li, i) => {
      const on = i === index - 1;
      li.classList.toggle('current', on);
      if (on) li.querySelector('button')!.setAttribute('aria-current', 'step');
      else li.querySelector('button')!.removeAttribute('aria-current');
    });
    // Keep the current move in view inside the list only: scrolling the page
    // would pull the board off screen on a phone.
    const list = $('replay-log');
    const cur = list.querySelector<HTMLElement>('li.current');
    if (cur) {
      const top = cur.offsetTop - list.offsetTop;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (top + cur.offsetHeight > list.scrollTop + list.clientHeight)
        list.scrollTop = top + cur.offsetHeight - list.clientHeight;
    }
    ($('back') as HTMLButtonElement).disabled = index === 0;
    ($('start') as HTMLButtonElement).disabled = index === 0;
    ($('fwd') as HTMLButtonElement).disabled = index === n;
    ($('end') as HTMLButtonElement).disabled = index === n;
    const playBtn = $('play');
    playBtn.innerHTML = playing
      ? `${ICONS.pause}<span>Pause</span>`
      : `${ICONS.play}<span>${index === n ? 'Replay' : 'Play'}</span>`;
    playBtn.setAttribute(
      'aria-label',
      playing ? 'Pause' : index === n ? 'Replay from the start' : 'Play',
    );
    $('speed-label').textContent = SPEED_LABEL[speed];
    // With a review: the engine's score on every house the player to move could sow.
    const here = reviews && !playing ? reviews[index] : undefined;
    scene.setMarks({
      lastMove: last ? { slot: record.moves[index - 1]!, player: last.mover } : null,
      playable: new Set(),
      hints: new Map(
        (here?.options ?? []).map((o) => [
          o.move,
          { label: shortScore(o.score), best: o.score === here!.options[0]!.score },
        ]),
      ),
    });
    const note = $('review-note');
    const about = index > 0 ? graded[index - 1] : undefined;
    note.hidden = !about;
    if (about) {
      note.textContent = describeReview(about);
      note.dataset.grade = about.grade;
    }
    wake.want(playing || reviewing);
  }

  // ---- Review: the engine grades every move (game/review.ts, ADR-0014).
  /** Moves graded so far (fills in while a review runs). */
  const graded: (MoveReview | undefined)[] = [];
  let reviews: MoveReview[] | null = null;
  let reviewing = false;
  let analyst: BotWorkerClient | null = null;
  const cacheKey = (() => {
    try {
      return encodeReplay(record);
    } catch {
      return null;
    }
  })();

  function badge(r: MoveReview) {
    graded[r.index] = r;
    const mark = GRADE_MARK[r.grade];
    const btn = root.querySelector<HTMLElement>(`#replay-log button[data-i="${r.index}"]`);
    if (!btn || !mark || btn.querySelector('.grade')) return;
    const el = document.createElement('span');
    el.className = `grade grade-${r.grade}`;
    el.textContent = mark;
    el.title = describeReview(r);
    el.setAttribute('aria-label', describeReview(r));
    btn.append(' ', el);
  }

  function showReview(all: MoveReview[]) {
    reviews = all;
    all.forEach(badge);
    const sum = summarize(all, record.human);
    const line = evalLine(
      all,
      model.positions,
      record.human,
      model.final ? model.final.you - model.final.them : null,
    );
    // Both lines on one scale, capped at 49 shells: past that the game is decided anyway.
    const peak = Math.min(49, chartPeak(model.lead, line));
    $('lead-path').setAttribute('d', leadPath(model.lead, CHART_W, CHART_H, peak));
    $('eval-path').setAttribute('d', leadPath(line, CHART_W, CHART_H, peak));
    $('key-ticks').innerHTML = sum.keyMoments
      .map((k) => {
        const x = (((k + 1) / Math.max(1, n)) * CHART_W).toFixed(1);
        return `<line class="${all[k]!.mover === record.human ? 'you' : 'bot'}" x1="${x}" x2="${x}" y1="${CHART_H - 12}" y2="${CHART_H - 1}" />`;
      })
      .join('');
    root.querySelector('.replay')!.classList.add('reviewed');

    const row = (label: string, a: string | number, b: string | number) =>
      `<tr><th scope="row">${label}</th><td>${a}</td><td>${b}</td></tr>`;
    const h = sum.human;
    const o = sum.opponent;
    const worst = sum.worst;
    $('review-body').innerHTML = `
      <table class="review-table" data-testid="review-table">
        <thead><tr><td></td><th scope="col">${esc(humanName)}</th><th scope="col" lang="tl">${esc(opp.name)}</th></tr></thead>
        <tbody>
          ${row('Best moves', `${h.best} of ${h.choices}`, `${o.best} of ${o.choices}`)}
          ${row('Inaccuracies <span class="grade grade-inaccuracy">?!</span>', h.inaccuracies, o.inaccuracies)}
          ${row('Mistakes <span class="grade grade-mistake">?</span>', h.mistakes, o.mistakes)}
          ${row('Blunders <span class="grade grade-blunder">??</span>', h.blunders, o.blunders)}
          ${row('Accuracy', `${h.accuracy}%`, `${o.accuracy}%`)}
        </tbody>
      </table>
      ${
        worst
          ? `<p>Costliest move: <button type="button" class="linklike" id="goto-worst" data-testid="goto-worst">move ${worst.index + 1}, ${worst.mover === record.human ? esc(humanName) : esc(opp.name)} ${sideLetter(worst.mover)}${houseNumber(worst.played)}</button>.</p>`
          : '<p>Nobody gave anything away: every move matched the engine.</p>'
      }
      <p class="muted small">Numbers on the houses are the engine's score for each move available there; gold is its choice. The dashed line is its forecast of the final margin. Short ticks under the chart mark mistakes and blunders. Moves are graded by the winning chances they gave up, so a slip in a game already decided counts for little.</p>`;
    const go = root.querySelector<HTMLButtonElement>('#goto-worst');
    if (go && worst) go.onclick = () => showMoment(worst.index);

    const btn = $<HTMLButtonElement>('review');
    btn.disabled = sum.keyMoments.length === 0;
    btn.innerHTML = `${ICONS.flag}<span>${sum.keyMoments.length ? 'Next mistake' : 'No mistakes'}</span>`;
    btn.onclick = () => {
      const next = sum.keyMoments.find((k) => k >= index) ?? sum.keyMoments[0];
      if (next !== undefined) showMoment(next);
    };
    render();
  }

  /** Show the position before move k with the engine's scores, pause, then play the move. */
  function showMoment(k: number) {
    playing = false;
    jump(k);
    // The link to a moment can sit far below the board on a phone: bring the board back.
    const top = root.querySelector('.arena')!.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight / 3)
      window.scrollTo({ top: window.scrollY + top - 8, behavior: 'auto' });
    const my = token;
    void wait(scene.reducedMotion ? 0 : 1100, my).then((ok) => {
      if (ok) void stepForward();
    });
  }

  async function runReview() {
    if (reviewing || reviews || n === 0) return;
    const cached = cacheKey ? reviewCache.get(cacheKey) : undefined;
    $('review-panel').hidden = false;
    if (cached) {
      showReview(cached);
      return;
    }
    reviewing = true;
    const btn = $<HTMLButtonElement>('review');
    btn.disabled = true;
    const label = btn.querySelector('span')!;
    $('review-body').innerHTML =
      `<p id="review-progress-text">The engine is checking every move…</p><progress id="review-progress" max="${n}" value="0"></progress>`;
    analyst = new BotWorkerClient();
    const client = analyst;
    try {
      const all = await reviewGame(
        model.positions,
        record.moves,
        async (p, i) => (await client.analyze(encodePosition(p), ANALYSIS_SPEC, i + 1)).moves,
        (r, done, total) => {
          badge(r);
          label.textContent = `${done} / ${total}`;
          const bar = root.querySelector<HTMLProgressElement>('#review-progress');
          if (bar) bar.value = done;
          if (r.index === index - 1) render();
        },
      );
      if (dead) return;
      if (cacheKey) reviewCache.set(cacheKey, all);
      reviewing = false;
      showReview(all);
    } catch (e) {
      if (dead || e instanceof CancelledError) return;
      reviewing = false;
      btn.disabled = false;
      label.textContent = 'Review';
      $('review-body').innerHTML =
        `<p>The review stopped (<span id="review-error"></span>). The moves checked so far keep their marks.</p>`;
      $('review-error').textContent = e instanceof Error ? e.message : String(e);
      render();
    } finally {
      client.cancel();
      analyst = null;
    }
  }
  let dead = false;

  /** Show a position at once, cancelling any animation. */
  function jump(to: number) {
    token++;
    scene.cancel();
    index = Math.max(0, Math.min(n, to));
    scene.setCounts(model.positions[index]!.slots);
    showScores(Array.from(model.positions[index]!.slots));
    render();
  }

  /** Animate the next move. Resolves false if something else took over meanwhile. */
  async function stepForward(): Promise<boolean> {
    if (index >= n) return false;
    const my = ++token;
    const before = model.positions[index]!;
    const move = record.moves[index]!;
    const scale = SPEED_SCALE[speed];
    scene.setMarks({
      lastMove: { slot: move, player: before.toMove },
      playable: new Set(),
      hints: new Map(), // the scores belong to the position being left
    });
    if (scale > 0) {
      const ok = await scene.playMove(before, applyMoveTraced(before, move).events, scale);
      if (!ok || my !== token) return false;
    }
    index++;
    scene.setCounts(model.positions[index]!.slots);
    showScores(Array.from(model.positions[index]!.slots));
    if (model.results[index - 1]!.extraTurn && !model.positions[index]!.over) sound.extraTurn();
    if (index === n && model.final) sound.end(model.final.outcome);
    render();
    return true;
  }

  const wait = (ms: number, my: number) =>
    new Promise<boolean>((r) => setTimeout(() => r(my === token), ms));

  async function autoplay() {
    if (index >= n) jump(0);
    playing = true;
    render();
    while (playing && index < n) {
      if (!(await stepForward())) break;
      const my = token;
      if (!(await wait(speed === 'slow' ? 700 : speed === 'normal' ? 420 : 160, my))) break;
    }
    playing = false;
    render();
  }

  function pause() {
    if (!playing) return;
    playing = false;
    jump(index); // stops a move halfway through and shows where it ended
  }

  // ---- Controls.
  $('start').onclick = () => {
    pause();
    jump(0);
  };
  $('back').onclick = () => {
    pause();
    jump(index - 1);
  };
  $('fwd').onclick = () => {
    if (playing) pause();
    // One tap, one move: a move still animating is finished at once, then the next one plays.
    if (scene.animating) jump(index + 1);
    void stepForward();
  };
  $('end').onclick = () => {
    pause();
    jump(n);
  };
  $('play').onclick = () => (playing ? pause() : void autoplay());
  $('speed').onclick = () => {
    const order: Speed[] = ['slow', 'normal', 'fast', 'instant'];
    speed = order[(order.indexOf(speed) + 1) % order.length]!;
    if (scene.animating) scene.fastForward();
    render();
  };
  scrub.addEventListener('input', () => {
    playing = false;
    jump(Number(scrub.value));
  });
  $('replay-log').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-i]');
    if (!b) return;
    playing = false;
    jump(Number(b.dataset.i) + 1);
  });
  $('review').onclick = () => void runReview();
  const shareBtn = $<HTMLButtonElement>('share');
  shareBtn.onclick = async () => {
    const url = replayUrl(record, location.href);
    const done = await shareOrCopy({
      title: 'Hasik replay',
      text: `A game of Sungka against ${opp.name}.`,
      url,
    });
    const label = shareBtn.querySelector('span')!;
    if (done === 'copied') label.textContent = 'Link copied';
    else if (done === 'failed') $('share-fallback').textContent = url;
  };
  $('rematch').onclick = () => {
    store.set(
      KEYS.settings,
      JSON.stringify({ ...settings, opponentId: opp.id, human: record.human }),
    );
    location.hash = '#/play';
  };
  stage.addEventListener('click', () => {
    if (scene.animating) scene.fastForward();
  });

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select, dialog')) return;
    if (e.key === 'ArrowRight') $('fwd').click();
    else if (e.key === 'ArrowLeft') $('back').click();
    else if (e.key === 'Home') $('start').click();
    else if (e.key === 'End') $('end').click();
    else if (e.key === ' ' && !t.closest('button, a')) $('play').click();
    else return;
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);

  // ---- Board size.
  let lastSize = '';
  function resize(force = false) {
    const w = wrap.clientWidth;
    if (w <= 0) return;
    const { reserved, side } = measureReserved(root.querySelector<HTMLElement>('.arena')!, wrap);
    const fit = fitBoard({
      wrapWidth: w,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      reserved,
      side,
    });
    const key = `${fit.width}|${fit.orientation}|${fit.maxHeight}`;
    if (!force && key === lastSize) return;
    lastSize = key;
    scene.resize(fit.width, fit.orientation, fit.maxHeight);
    const { width, height } = scene.canvasSize;
    stage.style.width = `${width}px`;
    stage.style.height = `${height}px`;
    root.querySelector('.replay')!.classList.toggle('portrait', fit.orientation === 'portrait');
    if (!scene.animating) scene.setCounts(model.positions[index]!.slots);
  }
  let frame = 0;
  const ro = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => resize());
  });
  ro.observe(wrap);
  const onWindowResize = () => resize();
  window.addEventListener('resize', onWindowResize);
  // The board's numbers are drawn on the canvas: draw them again once the typefaces arrive.
  void document.fonts?.ready.then(() => {
    if (canvas.isConnected) resize(true);
  });

  scene.setCounts(initialState().slots);
  resize(true);
  jump(0);

  return () => {
    token++;
    playing = false;
    dead = true;
    analyst?.cancel();
    scene.destroy();
    wake.destroy();
    ro.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onWindowResize);
  };
}

function template(
  m: ReplayModel,
  oppId: string,
  oppName: string,
  humanName: string,
  own: boolean,
): string {
  const n = m.record.moves.length;
  const f = m.final;
  const subtitle = f
    ? `${f.outcome === 'win' ? `${humanName === 'You' ? 'You won' : 'Player won'}` : f.outcome === 'loss' ? `${esc(oppName)} won` : 'Drawn'} ${f.you}–${f.them} in ${n} moves`
    : `${n} moves, unfinished`;
  const W = CHART_W;
  const H = CHART_H;
  const markers = m.leadChanges
    .map(
      (i) =>
        `<line x1="${((i / Math.max(1, n)) * W).toFixed(1)}" x2="${((i / Math.max(1, n)) * W).toFixed(1)}" y1="4" y2="${H - 4}" />`,
    )
    .join('');
  const moves = m.log
    .map((e, i) => {
      const [code, ...rest] = e.text.split(' · ');
      return `<li class="${e.mover === m.record.human ? 'you' : 'bot'}"><button type="button" data-i="${i}"><span class="ply">${i + 1}</span> <span>${esc(e.who)}</span> <b>${esc(code ?? '')}</b>${rest
        .map((t) => ` <em>${esc(t)}</em>`)
        .join('')}</button></li>`;
    })
    .join('');
  return `
  <section class="play replay" data-testid="replay">
    <div class="arena">
      <header class="replay-head">
        <h1>${esc(humanName)} <span class="vs">vs</span> <span lang="tl">${esc(oppName)}</span></h1>
        <p class="muted" data-testid="replay-summary">${subtitle}${own ? '' : ', shared replay'}</p>
      </header>
      <div class="seat seat-far">
        <span class="emblem">${emblem(oppId, 30)}</span>
        <span class="seat-id"><strong lang="tl">${esc(oppName)}</strong><span>${m.record.human === 1 ? 'Sowed first' : 'Sowed second'}</span></span>
        <span class="seat-state" id="far-state"></span>
        <span class="seat-score bot"><output id="score-bot">0</output><small>banked</small></span>
      </div>
      <div class="board-wrap" id="board-wrap">
        <div class="board-stage" id="board-stage">
          <canvas id="board" aria-hidden="true"></canvas>
        </div>
      </div>
      <div class="seat seat-near">
        <span class="emblem you">${youMark()}</span>
        <span class="seat-id"><strong>${esc(humanName)}</strong><span>${m.record.human === 0 ? 'Sowed first' : 'Sowed second'}</span></span>
        <span class="seat-state" id="near-state"></span>
        <span class="seat-score you"><output id="score-you">0</output><small>banked</small></span>
      </div>
      <div class="scrubber">
        <svg class="lead-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
          <line class="zero" x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" />
          <g class="changes">${markers}</g>
          <g class="key-ticks" id="key-ticks"></g>
          <path class="eval" id="eval-path" d="" />
          <path id="lead-path" d="${leadPath(m.lead, W, H)}" />
        </svg>
        <span class="lead-label lead-you" aria-hidden="true">${esc(humanName)} ahead</span>
        <span class="lead-label lead-bot" aria-hidden="true">${esc(oppName)} ahead</span>
        <label class="sr-only" for="scrub">Position in the game</label>
        <input id="scrub" type="range" min="0" max="${n}" step="1" value="0" data-testid="scrub" />
      </div>
      <p id="status" class="status" role="status" aria-live="polite" data-testid="replay-status"></p>
      <p id="review-note" class="review-note" data-testid="review-note" hidden></p>
      <div class="dock replay-dock" role="toolbar" aria-label="Replay controls">
        <span class="transport">
          <button id="start" class="tool" type="button" aria-label="Start of the game">${ICONS.first}</button>
          <button id="back" class="tool" type="button" aria-label="Previous move" data-testid="replay-back">${ICONS.prev}</button>
          <button id="play" class="tool primary" type="button" data-testid="replay-play"></button>
          <button id="fwd" class="tool" type="button" aria-label="Next move" data-testid="replay-next">${ICONS.next}</button>
          <button id="end" class="tool" type="button" aria-label="End of the game">${ICONS.last}</button>
          <span class="counter" id="counter" aria-hidden="true"></span>
        </span>
        <span class="dock-gap"></span>
        <button id="review" class="tool" type="button" data-testid="review"${n ? '' : ' disabled'}>${ICONS.review}<span>Review</span></button>
        <button id="speed" class="tool" type="button">${ICONS.speed}<span id="speed-label">Normal</span></button>
        <button id="share" class="tool" type="button" data-testid="replay-share">${ICONS.share}<span>Share</span></button>
        <button id="rematch" class="tool" type="button">${ICONS.newGame}<span>Play ${esc(oppName)}</span></button>
      </div>
      <p class="muted small" id="share-fallback"></p>
    </div>
    <aside class="rail" aria-label="Moves and review">
      <section id="review-panel" data-testid="review-panel" hidden>
        <h2>Review</h2>
        <div id="review-body"></div>
      </section>
      <section>
        <h2>Moves</h2>
        ${n ? `<ol class="log replay-log" id="replay-log" data-testid="replay-log">${moves}</ol>` : '<p class="muted">No moves.</p><ol id="replay-log"></ol>'}
      </section>
      <section class="rail-foot">
        <p class="muted small">Arrow keys step through the game, Space plays and pauses. Review asks the engine to check every move. The line above the slider shows who was ahead in the stores; ticks mark where the lead changed hands.</p>
      </section>
    </aside>
  </section>`;
}
