import { expect, test } from '@playwright/test';

// A runway inspection waits for the tower: the Ops 1 strip leads the bay, the arrow keys reach it and
// X lets the vehicle onto the runway (src/sim/game.ts issueOps, docs/RULES.md 8e).
test('the inspection vehicle asks for the runway and goes on only when cleared, by keyboard', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.locator('.level-card', { hasText: 'Santa Ana' }).click();
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).__atc;
    const g = app.game;
    g.aircraft.length = 0;
    g.startInspection(g.depRunway.id, 'fod', undefined, [1300, 2100]);
    app.speedIdx = 1;
  });
  const strip = page.locator('.strip.vehicle');
  await expect(strip).toContainText('OPS1');
  await expect(strip).toContainText('Requesting runway 27 for an inspection from B5 to B2');
  await expect(page.locator('.m-notam')).toContainText('CLOSED · OPS 1 WAITING');
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.popup')).toContainText('Ops 1');
  await page.screenshot({ path: 'test-results/inspection-request.png' });
  expect(await page.evaluate(() => (window as any).__atc.game.inspection.state)).toBe('request');
  await page.keyboard.press('x');
  await expect.poll(() => page.evaluate(() => (window as any).__atc.game.inspection?.state)).toBe('active');
  await expect(page.locator('.m-notam')).toContainText('CLOSED');
  await expect(strip).toContainText('Inspecting runway');
  await page.screenshot({ path: 'test-results/inspection-active.png' });
  expect(errors).toEqual([]);
});
