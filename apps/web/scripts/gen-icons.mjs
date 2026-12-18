// Renders the PWA icons from public/icons/*.svg with Playwright's Chromium.
// Run after changing the artwork: node apps/web/scripts/gen-icons.mjs
// The committed PNGs were then quantized to 128 colours (Pillow) to keep the
// precache small: about 32 KB for all four instead of 330 KB.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const dir = fileURLToPath(new URL('../public/icons/', import.meta.url));
const jobs = [
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'icon-512.png', 512],
  ['icon-maskable.svg', 'icon-maskable-512.png', 512],
  ['icon-maskable.svg', 'apple-touch-icon.png', 180],
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [src, out, size] of jobs) {
  const svg = readFileSync(dir + src, 'utf8');
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  await page.screenshot({
    path: dir + out,
    omitBackground: true,
    clip: { x: 0, y: 0, width: size, height: size },
  });
  console.log('wrote', out);
}
await browser.close();
