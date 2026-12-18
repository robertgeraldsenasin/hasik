/**
 * Installable, offline-capable app (ADR-0012). vite-plugin-pwa generates the
 * service worker at build time; it precaches every file of the build, the bot
 * worker included, so a game against any bot works with no connection at all.
 *
 * Updates never reload the page by themselves: a new version shows a bar with a
 * Reload button, so nobody loses a move to an update. (The game in progress is
 * saved anyway, ADR-0009.)
 */
import { registerSW } from 'virtual:pwa-register';
import { ICONS } from './ui/icons';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function notice(text: string, action?: { label: string; run: () => void }, ms?: number) {
  document.querySelector('.app-notice')?.remove();
  const bar = document.createElement('div');
  bar.className = 'app-notice';
  bar.setAttribute('role', 'status');
  const span = document.createElement('span');
  span.textContent = text;
  bar.append(span);
  if (action) {
    const b = document.createElement('button');
    b.className = 'btn primary';
    b.type = 'button';
    b.textContent = action.label;
    b.onclick = action.run;
    bar.append(b);
  }
  const close = document.createElement('button');
  close.className = 'icon-close';
  close.type = 'button';
  close.setAttribute('aria-label', 'Dismiss');
  close.innerHTML = ICONS.close;
  close.onclick = () => bar.remove();
  bar.append(close);
  document.body.append(bar);
  if (ms) setTimeout(() => bar.remove(), ms);
}

const standalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function setupPwa(): void {
  // ---- Install button: only when the browser offers installation.
  const btn = document.querySelector<HTMLButtonElement>('#install');
  let deferred: BeforeInstallPromptEvent | null = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    if (btn && !standalone()) btn.hidden = false;
  });
  if (btn) {
    btn.onclick = async () => {
      if (!deferred) return;
      await deferred.prompt();
      await deferred.userChoice;
      deferred = null;
      btn.hidden = true;
    };
  }
  window.addEventListener('appinstalled', () => {
    if (btn) btn.hidden = true;
    notice('Hasik is installed. You can open it from your home screen or apps.', undefined, 5000);
  });
  if (standalone()) document.documentElement.classList.add('standalone');

  // ---- Service worker.
  if (!('serviceWorker' in navigator)) return;
  const update = registerSW({
    onNeedRefresh() {
      notice('A new version of Hasik is ready.', {
        label: 'Reload',
        run: () => void update(true),
      });
    },
    onOfflineReady() {
      notice('Hasik is ready to play offline.', undefined, 4000);
    },
  });
}
