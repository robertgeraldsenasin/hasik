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
import { notice } from './ui/notice';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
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
