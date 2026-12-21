import { type Page, expect, test } from '@playwright/test';

/** Skip the first-visit rules card, optionally with extra saved settings. */
async function settings(page: Page, extra: Record<string, unknown> = {}) {
  await page.addInitScript((more) => {
    try {
      localStorage.setItem('hasik:settings', JSON.stringify({ seenHelp: true, ...more }));
    } catch {
      /* ignore */
    }
  }, extra);
}

const moveCount = (page: Page) => page.locator('[data-testid="move-log"] li').count();

test('a new game started by mistake can be undone', async ({ page }) => {
  await settings(page);
  await page.goto('/?anim=instant&level=2#/play');
  // House 2 ends the turn, so the bot answers.
  await page.getByTestId('house-2').click();
  await expect.poll(() => moveCount(page)).toBeGreaterThanOrEqual(2);
  const before = await moveCount(page);

  await page.getByTestId('new-game').click();
  await expect(page.locator('#setup-abandon')).toContainText(`${before} moves in`);
  await page.getByTestId('start-game').click();
  await expect.poll(() => moveCount(page)).toBe(0);

  const bar = page.locator('.app-notice');
  await expect(bar).toContainText('was put aside');
  await bar.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => moveCount(page)).toBe(before);
  await expect(bar).toHaveCount(0);

  // And it survives a reload, like any game in progress.
  await page.reload();
  await expect.poll(() => moveCount(page)).toBe(before);
});

test('no warning and no undo offer when there is nothing to lose', async ({ page }) => {
  await settings(page);
  await page.goto('/?anim=instant#/play');
  await page.getByTestId('new-game').click();
  await expect(page.locator('#setup-abandon')).toBeHidden();
  await page.getByTestId('start-game').click();
  await expect(page.locator('.app-notice')).toHaveCount(0);
});

test('rematch can swap who sows first', async ({ page }) => {
  await settings(page);
  await page.goto('/?anim=instant&level=1#/play');
  const result = page.getByTestId('result');
  for (let i = 0; i < 200 && !(await result.isVisible()); i++) {
    try {
      await page
        .locator('[data-testid^="house-"]:not([disabled])')
        .first()
        .click({ timeout: 2_000 });
    } catch {
      /* bot thinking or game over */
    }
  }
  await expect(page.getByTestId('rematch-swap')).toHaveText('Rematch, bot sows first');
  await page.getByTestId('rematch-swap').click();
  // The bot opens the new game.
  await expect(page.locator('[data-testid="move-log"] li.bot').first()).toBeVisible({
    timeout: 15_000,
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('every control has a visible label', async ({ page }) => {
    await settings(page);
    await page.goto('/?anim=instant#/play');
    for (const id of ['hint', 'undo', 'speed', 'view', 'sound', 'help']) {
      const label = page.locator(`[data-testid="${id}"] span`).first();
      await expect(label).toBeVisible();
      const box = (await label.boundingBox())!;
      expect(box.width).toBeGreaterThan(10);
    }
  });

  test('the undo bar is wide enough to read', async ({ page }) => {
    await settings(page);
    await page.goto('/?anim=instant&level=2#/play');
    await page.getByTestId('house-2').tap();
    await page.getByTestId('house-2').tap();
    await expect.poll(() => moveCount(page)).toBeGreaterThanOrEqual(1);
    await page.getByTestId('new-game').tap();
    await page.getByTestId('start-game').tap();
    const box = (await page.locator('.app-notice').boundingBox())!;
    expect(box.width).toBeGreaterThan(300);
    expect(box.height).toBeLessThan(120);
    // The new board is on screen, not scrolled away.
    await expect
      .poll(() =>
        page.evaluate(() => document.querySelector('.arena')!.getBoundingClientRect().top),
      )
      .toBeLessThan(200);
  });

  test('one-tap sowing is an option, and off by default', async ({ page }) => {
    await settings(page);
    await page.goto('/?anim=instant&level=2#/play');
    // Default: the first tap only aims.
    await page.getByTestId('house-2').tap();
    await expect(page.locator('.confirm')).toBeVisible();
    expect(await moveCount(page)).toBe(0);

    await page.getByTestId('new-game').tap();
    await page.getByTestId('pref-one-tap').tap();
    await page.getByRole('button', { name: 'Cancel' }).tap();
    await page.getByTestId('house-3').tap();
    await expect.poll(() => moveCount(page)).toBeGreaterThanOrEqual(1);

    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('hasik:settings')!));
    expect(saved.oneTap).toBe(true);
  });
});

test('one-tap is hidden where there is a mouse', async ({ page }) => {
  await settings(page);
  await page.goto('/#/play');
  await page.getByTestId('new-game').click();
  await expect(page.getByTestId('pref-one-tap')).toBeHidden();
});
