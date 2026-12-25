import { expect, test } from '@playwright/test';

// The visual language (docs/design/visual-language.md): two surfaces, two typefaces,
// motion only in answer to an action.

test('the typefaces load, the scorebook is paper, and the tools are unboxed', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('hasik:settings', JSON.stringify({ seenHelp: true })),
  );
  await page.goto('/?anim=instant#/play');
  await page.evaluate(() => document.fonts.ready);
  const look = await page.evaluate(() => {
    const cs = (sel: string) => getComputedStyle(document.querySelector(sel)!);
    return {
      serif: document.fonts.check('800 20px Alegreya'),
      sans: document.fonts.check('700 16px "Alegreya Sans"'),
      status: cs('#status').fontFamily,
      paper: cs('.rail').backgroundColor,
      paperInk: cs('.rail h2').color,
      paperCorner: cs('.rail').borderTopLeftRadius,
      toolBorder: cs('[data-testid="hint"]').borderTopWidth,
      toolBg: cs('[data-testid="hint"]').backgroundColor,
    };
  });
  expect(look.serif).toBe(true);
  expect(look.sans).toBe(true);
  expect(look.status).toMatch(/^"?Alegreya"?,/);
  expect(look.paper).toBe('rgb(220, 194, 143)');
  expect(look.paperInk).toBe('rgb(36, 23, 13)');
  expect(look.paperCorner).toBe('2px');
  expect(look.toolBorder).toBe('0px');
  expect(look.toolBg).toBe('rgba(0, 0, 0, 0)');
});

test('a sheet is put down when it opens, and simply appears for people who ask for less motion', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem('hasik:settings', JSON.stringify({ seenHelp: true })),
  );
  await page.goto('/?anim=instant#/play');
  await page.getByTestId('new-game').click();
  const moving = await page.evaluate(
    () => getComputedStyle(document.querySelector('dialog[open]')!).animationName,
  );
  expect(moving).toBe('place');
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByTestId('new-game').click();
  const still = await page.evaluate(
    () => getComputedStyle(document.querySelector('dialog[open]')!).animationName,
  );
  expect(still).toBe('none');
});
