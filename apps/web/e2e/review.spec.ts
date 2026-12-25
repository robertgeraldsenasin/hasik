import { type Page, expect, test } from '@playwright/test';

// A 40-move game of random legal moves, so there is plenty for the engine to object to.
const GAME = '/?anim=instant#/replay/1C0gHjEBfLiNgaKsqUgTIGU';

async function review(page: Page) {
  await page.goto(GAME);
  await expect(page.getByTestId('review-panel')).toBeHidden();
  await page.getByTestId('review').click();
  await expect(page.getByTestId('review-table')).toBeVisible({ timeout: 60_000 });
}

test('the engine reviews a game: marks, a summary, and a tour of the mistakes', async ({
  page,
}) => {
  await review(page);

  // Summary for both players.
  const table = page.getByTestId('review-table');
  await expect(table).toContainText('Best moves');
  await expect(table).toContainText('Blunders');
  await expect(table).toContainText('Accuracy');

  // Marks in the move list, each with a sentence for screen readers.
  const marks = page.locator('[data-testid="replay-log"] .grade');
  expect(await marks.count()).toBeGreaterThan(5);
  await expect(marks.first()).toHaveAttribute('aria-label', /Inaccuracy|Mistake|Blunder/);

  // The chart gains the engine's line and a tick per key moment.
  await expect(page.locator('#eval-path')).toHaveAttribute('d', /^M0\.0 /);
  expect(await page.locator('#key-ticks line').count()).toBeGreaterThan(0);

  // Clicking a marked move explains it under the status line.
  await marks.first().click();
  await expect(page.getByTestId('review-note')).toContainText(/Inaccuracy|Mistake|Blunder/);

  // "Next mistake" walks to a key moment and plays the move.
  await page.keyboard.press('Home');
  await expect(page.getByTestId('review-note')).toBeHidden();
  await expect(page.getByTestId('review')).toHaveText('Next mistake');
  await page.getByTestId('review').click();
  await expect(page.getByTestId('review-note')).toContainText(/Mistake|Blunder/, {
    timeout: 10_000,
  });
  const first = await page.getByTestId('replay-status').textContent();
  await page.getByTestId('review').click();
  await expect(page.getByTestId('replay-status')).not.toHaveText(first!, { timeout: 10_000 });

  // The costliest move is one click away.
  await page.getByTestId('goto-worst').click();
  await expect(page.getByTestId('review-note')).toContainText(/Mistake|Blunder/, {
    timeout: 10_000,
  });
});

test('the same game always gets the same review, and coming back does not redo it', async ({
  page,
}) => {
  await review(page);
  const first = await page.getByTestId('review-table').innerText();

  // Leave and come back within the app: the finished review is reused at once.
  await page.locator('nav a[data-page="about"]').click();
  await expect(page.locator('main h1').first()).toBeVisible();
  await page.goBack();
  await page.getByTestId('review').click();
  await expect(page.getByTestId('review-table')).toBeVisible({ timeout: 2_000 });
  expect(await page.getByTestId('review-table').innerText()).toBe(first);

  // A fresh load recomputes it and reaches the same verdicts.
  await page.reload();
  await page.getByTestId('review').click();
  await expect(page.getByTestId('review-table')).toBeVisible({ timeout: 60_000 });
  expect(await page.getByTestId('review-table').innerText()).toBe(first);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('review is labelled, and a key moment brings the board back on screen', async ({ page }) => {
    await page.goto(GAME);
    const label = page.locator('[data-testid="review"] span');
    await expect(label).toBeVisible();
    await expect(label).toHaveText('Review');
    await page.getByTestId('review').tap();
    await expect(page.getByTestId('review-table')).toBeVisible({ timeout: 60_000 });

    // The link sits below the board; following it must not leave the board off screen.
    await page.getByTestId('goto-worst').scrollIntoViewIfNeeded();
    await page.getByTestId('goto-worst').tap();
    await expect
      .poll(() =>
        page.evaluate(() => document.querySelector('.arena')!.getBoundingClientRect().top),
      )
      .toBeGreaterThanOrEqual(0);
    await expect(page.locator('#board')).toBeInViewport();
    const m = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(m).toBeLessThanOrEqual(390);
  });
});
