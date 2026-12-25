/**
 * Guards the visual language (docs/design/visual-language.md, ADR-0015).
 *
 * These are the habits a stock interface kit slides back into. Each check names
 * the rule it protects, so a failure says what to do instead.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const at = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const css = readFileSync(at('src/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const html = readFileSync(at('index.html'), 'utf8');
const declarations = (prop: string) =>
  [...css.matchAll(new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([^;}]+)`, 'g'))].map((m) =>
    m[1]!.trim(),
  );

describe('what we never do', () => {
  it('no pills: corners are square, 2px or 3px, and round only for round things', () => {
    const allowed = new Set(['0', '2px', '3px', '50%', '58% 42% 55% 45% / 52% 60% 40% 48%']);
    const radii = declarations('border-radius');
    expect(radii.length).toBeGreaterThan(5);
    expect(radii.filter((r) => !allowed.has(r))).toEqual([]);
  });

  it('no glass: nothing blurs what is behind it', () => {
    expect(css).not.toMatch(/backdrop-filter/);
  });

  it('no coloured stripe down the edge of a box', () => {
    expect(declarations('border-left')).toEqual([]);
    expect(declarations('border-left-color')).toEqual([]);
    expect(css).not.toMatch(/box-shadow:\s*inset\s+\d+px\s+0\s+0\s+var\(--(you|bot|pula)\)/);
  });

  it('no gradient text', () => {
    expect(css).not.toMatch(/background-clip:\s*text/);
  });

  it('no uppercase labels', () => {
    expect(declarations('text-transform')).toEqual([]);
  });

  it('no typeface beyond the two families and code', () => {
    const families = declarations('font-family').filter((f) => !f.startsWith("'Alegreya"));
    expect(families.every((f) => f.startsWith('var(--font-') || f.startsWith('ui-monospace'))).toBe(
      true,
    );
    expect(declarations('--font-display')[0]).toMatch(/^'Alegreya',/);
    expect(declarations('--font-ui')[0]).toMatch(/^'Alegreya Sans',/);
  });

  it('no middle dots or arrows gluing words together in the page shell', () => {
    const text = html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ');
    expect(text).not.toMatch(/[·→]/);
  });
});

describe('what must stay true', () => {
  it('every font the stylesheet names is in the app, with its licence', () => {
    const files = [...css.matchAll(/url\('\/fonts\/([^']+)'\)/g)].map((m) => m[1]!);
    expect(files.length).toBe(4);
    for (const f of files) expect(existsSync(at(`public/fonts/${f}`))).toBe(true);
    expect(existsSync(at('public/fonts/OFL-Alegreya.txt'))).toBe(true);
    expect(existsSync(at('public/fonts/OFL-Alegreya-Sans.txt'))).toBe(true);
  });

  it('text never waits for a font: every face swaps', () => {
    const faces = css.match(/@font-face\s*{[^}]+}/g) ?? [];
    expect(faces.length).toBe(4);
    for (const f of faces) expect(f).toMatch(/font-display:\s*swap/);
  });

  it('every animation is switched off for people who ask for less motion', () => {
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced.length).toBeGreaterThan(50);
    const animated = [...css.matchAll(/([^{}]+){[^{}]*\banimation:\s*(?!none)[^;]+;[^{}]*}/g)]
      .map((m) =>
        m[1]!
          .trim()
          .split(/\s*,\s*/)
          .pop()!,
      )
      .filter((sel) => !sel.startsWith('@') && !/^\d|^from$|^to$/.test(sel));
    expect(animated.length).toBeGreaterThan(5);
    const flat = reduced.replace(/\s+/g, ' ');
    for (const sel of animated) expect(flat).toContain(sel.replace(/\s+/g, ' '));
  });

  it('paper re-points the floor tokens at ink, so words on paper are never cream or saffron', () => {
    const paper = css.match(/\.rail,\s*\.dialog,[^{]+{([^}]+)}/)?.[1] ?? '';
    expect(paper).toMatch(/--text:\s*var\(--ink\)/);
    expect(paper).toMatch(/--muted:\s*var\(--ink-soft\)/);
    expect(paper).toMatch(/background-color:\s*var\(--manila\)/);
    expect(paper).toMatch(/border-radius:\s*2px/);
  });
});
