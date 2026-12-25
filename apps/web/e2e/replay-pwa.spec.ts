import { type Page, expect, test } from '@playwright/test';

/** Skip the first-visit rules card. */
async function skipHelp(page: Page) {
  await page.addInitScript(() => {
    try {
      const raw = localStorage.getItem('hasik:settings');
      const s = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      localStorage.setItem('hasik:settings', JSON.stringify({ ...s, seenHelp: true }));
    } catch {
      /* ignore */
    }
  });
}

/** Play a whole game against level 1 by always sowing the first playable house. */
async function playToTheEnd(page: Page) {
  await page.goto('/?anim=instant&level=1#/play');
  const result = page.getByTestId('result');
  for (let i = 0; i < 200; i++) {
    if (await result.isVisible()) return;
    const house = page.locator('[data-testid^="house-"]:not([disabled])').first();
    try {
      await house.click({ timeout: 2_000 });
    } catch {
      // The bot is thinking, or the game just ended: look again.
    }
  }
  await expect(result).toBeVisible({ timeout: 20_000 });
}

test('a finished game can be watched again, stepped through and shared', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await skipHelp(page);
  await playToTheEnd(page);

  // Share the replay from the result screen: the link lands on the clipboard.
  await page.getByTestId('share-replay').click();
  await expect(page.getByTestId('share-replay')).toHaveText('Link copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/#\/replay\/1[A-Za-z0-9_-]{2,}$/);

  // Watch it: the viewer opens at the start of the game.
  await page.getByTestId('watch-replay').click();
  await expect(page.getByTestId('replay')).toBeVisible();
  await expect(page.getByTestId('replay-summary')).toContainText(/You (won|lost)|Drawn|won/);
  await expect(page.getByTestId('replay-status')).toContainText('Start of the game');
  const total = Number(await page.getByTestId('scrub').getAttribute('max'));
  expect(total).toBeGreaterThan(10);

  // Step forward one move, then jump to the end with the keyboard.
  await page.getByTestId('replay-next').click();
  await expect(page.getByTestId('replay-status')).toContainText(`Move 1 of ${total}`);
  await page.keyboard.press('End');
  await expect(page.getByTestId('replay-status')).toContainText(/win|draw/i);
  await page.keyboard.press('Home');
  await expect(page.getByTestId('replay-status')).toContainText('Start of the game');

  // Clicking a move in the list jumps to the position after it.
  await page.locator('[data-testid="replay-log"] button[data-i="4"]').click();
  await expect(page.getByTestId('replay-status')).toContainText(`Move 5 of ${total}`);

  // The play page offers the last game too, after a reload.
  await page.goto('/#/play');
  await expect(page.getByTestId('last-replay')).toBeVisible();

  // The shared link opens the same game on a fresh device (no saved data).
  const fresh = await context.browser()!.newContext();
  const other = await fresh.newPage();
  await other.goto(link.replace(/^https?:\/\/[^/]+/, 'http://localhost:4173'));
  await expect(other.getByTestId('replay-summary')).toContainText('shared replay');
  await expect(other.getByTestId('scrub')).toHaveAttribute('max', String(total));
  await fresh.close();
});

test('a broken replay link explains itself instead of failing', async ({ page }) => {
  await page.goto('/#/replay/1Cz!!');
  await expect(page.getByTestId('replay-empty')).toContainText('doesn’t work');
  await page.goto('/#/replay');
  await expect(page.getByTestId('replay-empty')).toContainText('No game to replay yet');
});

test('installable, and a game keeps working offline', async ({ page, context }) => {
  await skipHelp(page);
  await page.goto('/?anim=instant&level=2#/play');

  const manifest = await page.evaluate(async () => {
    const href = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href;
    return (await fetch(href)).json() as Promise<Record<string, unknown>>;
  });
  expect(manifest.short_name).toBe('Hasik');
  expect(manifest.display).toBe('standalone');
  expect((manifest.icons as unknown[]).length).toBeGreaterThanOrEqual(3);

  // Wait for the service worker to finish precaching, then cut the network.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('status')).toContainText('Your move');
  // The typefaces come from the cache too.
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('800 20px Alegreya'))).toBe(true);

  // The bot runs in a worker loaded from the cache: it still answers. (House 2
  // ends the turn; house 1 would land in the store and give an extra turn.)
  await page.getByTestId('house-2').click();
  await expect(page.locator('[data-testid="move-log"] li.bot').first()).toBeVisible({
    timeout: 20_000,
  });
  // A lazily loaded page opens offline too.
  await page.goto('/#/about');
  await expect(page.locator('main h1').first()).toBeVisible();
  await context.setOffline(false);
});

for (const vp of [
  { name: 'phone', width: 390, height: 844 },
  { name: 'small phone', width: 360, height: 640 },
  { name: 'phone on its side', width: 844, height: 390 },
  { name: 'tablet', width: 820, height: 1180 },
]) {
  test.describe(`on a ${vp.name}`, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: true,
      isMobile: true,
    });

    test('nothing scrolls sideways and New game is on screen', async ({ page }) => {
      await skipHelp(page);
      await page.goto('/?anim=instant#/play');
      await expect(page.getByTestId('new-game')).toBeVisible();
      const m = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
      }));
      expect(m.scroll).toBeLessThanOrEqual(vp.width);
      expect(m.inner).toBe(vp.width);
      const box = (await page.getByTestId('new-game').boundingBox())!;
      const navTop = await page.evaluate(() => {
        const nav = document.querySelector('.site-header nav')!;
        return getComputedStyle(nav).position === 'fixed'
          ? nav.getBoundingClientRect().top
          : window.innerHeight;
      });
      // Small phones may scroll a little, but never with the button under the tab bar.
      if (vp.height >= 700 || vp.width > vp.height)
        expect(box.y + box.height).toBeLessThanOrEqual(navTop);
    });
  });
}
