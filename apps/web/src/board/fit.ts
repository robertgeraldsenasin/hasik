/**
 * How big the board may be on this screen. Pure, so it is unit-tested.
 *
 * The board takes whatever height the rest of the page leaves free, so the
 * controls stay on screen on every device: `reserved` is the height of
 * everything else stacked with the board (header, seats, status, controls,
 * bottom navigation). On short landscape screens (phones turned sideways) the
 * page puts the seats and controls beside the board instead (`side`), so only
 * the header is reserved.
 */
import type { Orientation } from './layout';

export interface FitInput {
  /** Width of the board's container, CSS px. */
  readonly wrapWidth: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  /** Height of everything else that has to stay on screen with the board. */
  readonly reserved: number;
  /** The seats and controls sit beside the board (short landscape screens). */
  readonly side: boolean;
}

export interface Fit {
  readonly orientation: Orientation;
  readonly width: number;
  /** The tallest the board's canvas may be. Only ever shrinks the board. */
  readonly maxHeight: number;
}

/** Below this the pits would be smaller than a fingertip, so the page scrolls instead. */
export const MIN_PORTRAIT_HEIGHT = 340;
export const MIN_LANDSCAPE_HEIGHT = 170;

export function fitBoard(f: FitInput): Fit {
  const portrait = !f.side && f.wrapWidth < 560 && f.viewportHeight > f.viewportWidth * 1.1;
  const width = Math.max(
    0,
    Math.floor(portrait ? Math.min(f.wrapWidth, 440) : Math.min(f.wrapWidth, 1000)),
  );
  const free = Math.floor(f.viewportHeight - f.reserved);
  return portrait
    ? { orientation: 'portrait', width, maxHeight: Math.max(MIN_PORTRAIT_HEIGHT, free) }
    : { orientation: 'landscape', width, maxHeight: Math.max(MIN_LANDSCAPE_HEIGHT, free) };
}

/**
 * Measure `reserved` for a page laid out as `.arena` (a column with the board's
 * wrapper in it) below a header. CSS sets `--board-side: 1` on `.arena` when the
 * controls move beside the board.
 */
export function measureReserved(
  arena: HTMLElement,
  wrap: HTMLElement,
): { reserved: number; side: boolean } {
  const side = getComputedStyle(arena).getPropertyValue('--board-side').trim() === '1';
  const top = arena.getBoundingClientRect().top + window.scrollY;
  const nav = document.querySelector<HTMLElement>('.site-header nav');
  const bottomNav = nav && getComputedStyle(nav).position === 'fixed' ? nav.offsetHeight : 0;
  const stacked = side ? 0 : Math.max(0, arena.offsetHeight - wrap.offsetHeight);
  return { reserved: top + bottomNav + stacked + 10, side };
}
