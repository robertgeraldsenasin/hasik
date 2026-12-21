/**
 * A small bar at the top of the screen with an optional action button, for
 * things that need a reply but must not block the game: "A new version is
 * ready — Reload", "New game started — Undo". One at a time; returns a function
 * that dismisses it.
 */
import { ICONS } from './icons';

export function notice(
  text: string,
  action?: { readonly label: string; readonly run: () => void },
  ms?: number,
): () => void {
  document.querySelector('.app-notice')?.remove();
  const bar = document.createElement('div');
  bar.className = 'app-notice';
  bar.setAttribute('role', 'status');
  const span = document.createElement('span');
  span.textContent = text;
  bar.append(span);
  let timer = 0;
  const dismiss = () => {
    window.clearTimeout(timer);
    bar.remove();
  };
  if (action) {
    const b = document.createElement('button');
    b.className = 'btn primary';
    b.type = 'button';
    b.textContent = action.label;
    b.onclick = () => {
      dismiss();
      action.run();
    };
    bar.append(b);
  }
  const close = document.createElement('button');
  close.className = 'icon-close';
  close.type = 'button';
  close.setAttribute('aria-label', 'Dismiss');
  close.innerHTML = ICONS.close;
  close.onclick = dismiss;
  bar.append(close);
  document.body.append(bar);
  if (ms) timer = window.setTimeout(dismiss, ms);
  return dismiss;
}
