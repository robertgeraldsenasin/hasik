import './styles.css';
import { setupPwa } from './pwa';
import { mountPlay } from './views/play';

const root = document.querySelector<HTMLElement>('#app')!;

/** A small tile of seeded noise for the page background, so the dark doesn't band. */
function paintGrain() {
  try {
    const size = 140;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d');
    if (!x) return;
    const img = x.createImageData(size, size);
    let seed = 9;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const v = seed & 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 9;
    }
    x.putImageData(img, 0, 0);
    document.documentElement.style.setProperty('--grain', `url(${c.toDataURL()})`);
  } catch {
    /* a plain background is fine */
  }
}
paintGrain();
let cleanup: (() => void) | void;

/** A visible, dismissible notice instead of a silently broken page. */
function showError(message: string) {
  let bar = document.querySelector<HTMLElement>('.error-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'error-bar';
    bar.setAttribute('role', 'alert');
    document.body.prepend(bar);
  }
  bar.innerHTML = '';
  const text = document.createElement('span');
  text.textContent = `Something went wrong: ${message}. Reloading the page usually fixes it; your game is saved.`;
  const close = document.createElement('button');
  close.className = 'btn';
  close.textContent = 'Dismiss';
  close.onclick = () => bar!.remove();
  bar.append(text, close);
}

window.addEventListener('error', (e) => {
  // Browsers report this when a resize settles over two frames. It is harmless.
  if (/ResizeObserver loop/.test(e.message ?? '')) return;
  showError(e.message || 'an unexpected error');
});
window.addEventListener('unhandledrejection', (e) => {
  const r: unknown = e.reason;
  if (r instanceof Error && r.name === 'CancelledError') return;
  showError(r instanceof Error ? r.message : String(r));
});

/**
 * Play is the landing page, so it ships in the first bundle. The other pages load
 * on first visit (dynamic import), which keeps the first download small; the
 * service worker precaches them too, so they still open offline.
 */
const lazyViews = {
  leaderboard: () =>
    import('./views/leaderboard').then((m) => (r: HTMLElement) => void m.mountLeaderboard(r)),
  about: () => import('./views/about').then((m) => (r: HTMLElement) => void m.mountAbout(r)),
  replay: () =>
    import('./views/replay').then((m) => (r: HTMLElement, arg?: string) => m.mountReplay(r, arg)),
} as const;
type LazyPage = keyof typeof lazyViews;
let routeId = 0;

function startError(e: unknown) {
  root.innerHTML = `<section class="prose"><h1>Hasik couldn't start</h1>
    <p>Your browser is missing something the game needs (<span id="start-error"></span>).
    Try an up-to-date Chrome, Edge, Firefox or Safari.</p></section>`;
  root.querySelector('#start-error')!.textContent = e instanceof Error ? e.message : String(e);
}

async function route() {
  const my = ++routeId;
  cleanup?.();
  cleanup = undefined;
  // #/replay/<code> carries an argument; every other page is just #/<name>.
  const [page = 'play', ...rest] = (location.hash.replace(/^#\/?/, '') || 'play').split('/');
  const arg = rest.join('/') || undefined;
  document.querySelectorAll<HTMLAnchorElement>('nav a').forEach((a) => {
    a.toggleAttribute('aria-current', a.dataset.page === page);
  });
  document.body.dataset.page = page;
  try {
    if (page in lazyViews) {
      root.innerHTML = '<p class="loading" aria-busy="true">Loading…</p>';
      let mount;
      try {
        mount = await lazyViews[page as LazyPage]();
      } catch {
        if (my !== routeId) return;
        root.innerHTML = `<section class="prose"><h1>This page didn't load</h1>
          <p>Check your connection and try again. Games you play are saved on this device.</p>
          <p><button class="btn primary" type="button" id="retry-route">Try again</button>
          <a class="btn" href="#/play">Play</a></p></section>`;
        root.querySelector<HTMLButtonElement>('#retry-route')!.onclick = () => void route();
        return;
      }
      if (my !== routeId) return;
      cleanup = mount(root, arg) ?? undefined;
    } else {
      cleanup = mountPlay(root, { tutorial: page === 'learn' });
    }
  } catch (e) {
    startError(e);
  }
  root.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', () => void route());
void route();
setupPwa();
