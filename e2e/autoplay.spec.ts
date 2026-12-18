import { expect, test } from '@playwright/test';

// Autoplay: the bot works the tower on the radio while the player watches, and can hand it back at any time.

test('autoplay runs the tower, can be taken over, and its shift does not count for best scores', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  const btn = page.locator('.ap-btn');
  const banner = page.locator('.autoplay-banner');
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await expect(banner).toBeHidden();

  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Autoplay');
  await page.locator('[data-speed="4"]').click();
  // The bot's instructions go out on the radio like typed ones.
  await expect(page.locator('.log')).toContainText(/cleared|taxi|push/i, { timeout: 30_000 });

  // Take over: the bot stops talking.
  await banner.getByRole('button', { name: 'Take over' }).click();
  await expect(banner).toBeHidden();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  const atc = () => page.evaluate(() => (window as any).__atc.game.log.filter((m: { who: string }) => m.who === 'atc').length as number);
  const before = await atc();
  await page.waitForTimeout(1500);
  expect(await atc()).toBe(before);

  // Shift + A hands it back; the rest of the shift is fast-forwarded through the bot.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Shift+A');
  await expect(banner).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).__atc;
    for (let i = 0; i < 4 * 3600 && !app.game.won && !app.game.over; i++) app.autoplay.advance(1);
  });
  await expect(page.locator('.card.end')).toBeVisible();
  await expect(page.locator('.card.end')).toContainText('Autoplay played this shift');
  await expect(banner).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('tower-atc-best'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('tower-atc-save'))).toBeNull();
});

test('no autoplay in the tutorial', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(0).click();
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.locator('.ap-btn')).toHaveCount(0);
});

test('on a phone, autoplay is a switch in the quick settings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  await expect(page.locator('.ap-btn')).toBeHidden();
  await page.locator('[data-act=quick]').click();
  await page.locator('.qs-autoplay').check();
  const banner = page.locator('.autoplay-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('The bot has the tower.');
  const box = await banner.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(box!.height).toBeLessThan(60);
});
