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
import { applyMoveTraced, initialState } from '@hasik/engine';
import { createSound } from '../audio/sound';
import { fitBoard, measureReserved } from '../board/fit';
import { SPEEDS, SPEED_SCALE, type Speed } from '../board/pacing';
import { BoardScene } from '../board/scene';
import { OPPONENTS, OPPONENT_IDS, opponentById } from '../game/opponents';
import { type GameRecord, decodeReplay, replayUrl } from '../game/replay-code';
import { type ReplayModel, buildReplay, leadPath } from '../game/replay-model';
import { KEYS, parseLastGame, parseSettings, store } from '../game/save';
import { createWakeLock, shareOrCopy, vibrate } from '../ui/device';
import { ICONS, emblem, youMark } from '../ui/icons';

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
      statusEl.textContent = `Move ${index} of ${n}: ${last.who}, ${last.text}.`;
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
    scene.setMarks({
      lastMove: last ? { slot: record.moves[index - 1]!, player: last.mover } : null,
      playable: new Set(),
    });
    wake.want(playing);
  }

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
    scene.setMarks({ lastMove: { slot: move, player: before.toMove }, playable: new Set() });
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

  scene.setCounts(initialState().slots);
  resize(true);
  jump(0);

  return () => {
    token++;
    playing = false;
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
  const W = 1000;
  const H = 56;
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
        <p class="muted" data-testid="replay-summary">${subtitle}${own ? '' : ' · shared replay'}</p>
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
          <path d="${leadPath(m.lead, W, H)}" />
        </svg>
        <span class="lead-label lead-you" aria-hidden="true">${esc(humanName)} ahead</span>
        <span class="lead-label lead-bot" aria-hidden="true">${esc(oppName)} ahead</span>
        <label class="sr-only" for="scrub">Position in the game</label>
        <input id="scrub" type="range" min="0" max="${n}" step="1" value="0" data-testid="scrub" />
      </div>
      <p id="status" class="status" role="status" aria-live="polite" data-testid="replay-status"></p>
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
        <button id="speed" class="tool" type="button">${ICONS.speed}<span id="speed-label">Normal</span></button>
        <button id="share" class="tool" type="button" data-testid="replay-share">${ICONS.share}<span>Share</span></button>
        <button id="rematch" class="tool" type="button">${ICONS.newGame}<span>Play ${esc(oppName)}</span></button>
      </div>
      <p class="muted small" id="share-fallback"></p>
    </div>
    <aside class="rail" aria-label="Moves">
      <section>
        <h2>Moves</h2>
        ${n ? `<ol class="log replay-log" id="replay-log" data-testid="replay-log">${moves}</ol>` : '<p class="muted">No moves.</p><ol id="replay-log"></ol>'}
      </section>
      <section class="rail-foot">
        <p class="muted small">Arrow keys step through the game, Space plays and pauses. The line above the slider shows who was ahead in the stores; ticks mark where the lead changed hands.</p>
      </section>
    </aside>
  </section>`;
}
