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
  // H holds the approved push, P resumes it (the same keys as everywhere else).
  await page.keyboard.press('h');
  await expect.poll(() => page.evaluate(() => { const app = (window as any).__atc; return app.game.byCallsign(app.selected)?.push?.state; })).toBe('held');
  await expect(page.locator('.popup')).toContainText('Pushback approved');
  await page.keyboard.press('p');
  await expect.poll(() => page.evaluate(() => { const app = (window as any).__atc; return app.game.byCallsign(app.selected)?.push?.state; })).toBe('approved');
});

test('the arrow keys pick which taxiway to hold short of and O sends it', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('.level-card', { hasText: 'Santa Ana' });
  await card.focus();
  await page.keyboard.press('Enter');
  await page.evaluate(() => {
    const app = (window as any).__atc;
    const g = app.game;
    const ac = g.spawnDeparture();
    if (ac.push) {
      ac.push.state = 'ready';
      ac.pos = { ...g.airport.nodes.get(ac.push.node).pos };
    }
    g.issue({ callsign: ac.callsign, kind: 'taxi' });
    g.step(0.1);
    app.select(ac.callsign, true);
  });
  await page.locator('[data-speed="0"]').click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const opts: string[] = await page.evaluate(() => { const app = (window as any).__atc; return app.game.holdShortOptions(app.game.byCallsign(app.selected)); });
  expect(opts.length).toBeGreaterThan(1);
  await expect(page.locator('.popup .cmd-holdShortOf.picked')).toContainText(opts[0]);
  // Plain arrows pick a departure's runway entry while it taxis; Shift + arrows then pick the hold short.
  const shift = await page.evaluate(() => { const app = (window as any).__atc; const ac = app.game.byCallsign(app.selected); return !!ac.entry || app.game.taxiEntryOptions(ac).length > 0; });
  await page.keyboard.press(shift ? 'Shift+ArrowRight' : 'ArrowRight');
  await expect(page.locator('.popup .cmd-holdShortOf.picked')).toContainText(opts[1]);
  await page.keyboard.press('o');
  await expect
    .poll(() => page.evaluate(() => { const app = (window as any).__atc; return app.game.byCallsign(app.selected)?.holdShort?.twy; }))
    .toBe(opts[1]);
});
