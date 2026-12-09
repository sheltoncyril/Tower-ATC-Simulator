import { expect, test } from '@playwright/test';

// After a wind-shift runway change, a departure waiting at the old runway gets "Depart from" buttons,
// and Shift + Left / Right then T re-taxi it (src/sim/game.ts reTaxi, docs/RULES.md 8d).
test('a departure is re-taxied to the new runway after a runway change, by keyboard', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.locator('.level-card', { hasText: 'Santa Ana' }).click();
  await expect(page.locator('canvas').first()).toBeVisible();
  const cs = await page.evaluate(() => {
    const app = (window as any).__atc;
    const g = app.game;
    g.aircraft.length = 0;
    const d = g.spawnDeparture();
    d.flags.add('tailwindNo');
    // Fast-forward to the Santa Ana (the level's wind shift), keeping only this departure.
    for (let i = 0; i < 20000 && !(d.waitReason === 'holdingPoint' && g.runwayChange?.state === 'planned'); i++) {
      g.aircraft.splice(0, g.aircraft.length, d);
      // Pushback first where the level uses it, then taxi (before the change, for runway 27).
      const cmds = g.available(d);
      if (cmds.includes('pushback')) g.issue({ callsign: d.callsign, kind: 'pushback' });
      else if (d.phase === 'holding' && d.waitReason === 'stand' && cmds.includes('taxi')) g.issue({ callsign: d.callsign, kind: 'taxi' });
      g.step(0.1);
    }
    app.speedIdx = 0;
    return d.callsign as string;
  });
  const strip = page.locator('.strip', { hasText: cs }).first();
  await strip.locator('.s-cs').click();
  await expect(strip).toContainText('Depart from');
  await expect(strip).toContainText('requests 09');
  await page.screenshot({ path: 'test-results/retaxi-popup.png' });
  await page.keyboard.press('t');
  await expect.poll(() => page.evaluate((c) => (window as any).__atc.game.byCallsign(c).runway.name, cs)).toBe('09');
  expect(errors).toEqual([]);
});
