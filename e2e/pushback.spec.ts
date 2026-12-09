import { expect, test } from '@playwright/test';

// Pushback with the keyboard alone (src/sim/pushback.ts): ] selects the aircraft, P approves the push.

test('a push back is approved with the P key and the aircraft pushes onto the taxilane', async ({ page }) => {
  await page.goto('/');
  // San Diego: Santa Ana winds, the first Medium shift (nose-in stands).
  const card = page.locator('.level-card', { hasText: 'Santa Ana' });
  await card.focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-speed="4"]').click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__atc.game.aircraft.some((a: any) => a.push?.state === 'request')), { timeout: 30_000 })
    .toBe(true);
  await page.locator('[data-speed="0"]').click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // Step through the strips until the one asking for pushback is selected.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press(']');
    const asking = await page.evaluate(() => {
      const app = (window as any).__atc;
      const ac = app.selected && app.game.byCallsign(app.selected);
      return ac?.push?.state === 'request';
    });
    if (asking) break;
  }
  await expect(page.locator('.popup')).toContainText('Pushback approved');
  await page.keyboard.press('p');
  await expect
    .poll(() => page.evaluate(() => (window as any).__atc.game.log.some((m: any) => m.who === 'atc' && /push back approved/.test(m.text))))
    .toBe(true);
});
