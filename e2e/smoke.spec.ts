import { expect, type Page, test } from '@playwright/test';

/** Fails the test on any uncaught page error or console error. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

test('menu lists every shift', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  const cards = page.locator('.level-card');
  await expect(cards.first()).toBeVisible();
  const ids = await page.locator('.level-card .icao').allTextContents();
  expect(ids.length).toBeGreaterThanOrEqual(15);
  for (const icao of ['KSAN', 'KLGA', 'KLAX', 'EGLL', 'OMDB']) expect(ids).toContain(icao);
  expect(errors).toEqual([]);
});

test('every shift loads and runs without errors', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  const count = await page.locator('.level-card').count();
  for (let i = 0; i < count; i++) {
    await page.locator('.level-card').nth(i).click();
    await expect(page.locator('canvas')).toBeVisible();
    // Run at 8x for a moment so traffic appears and the renderer draws real aircraft.
    await page.locator('[data-speed="4"]').click();
    // The tutorial starts with its guide box; every other shift spawns traffic quickly.
    const ready = i === 0 ? page.locator('.tutorial') : page.locator('.strip').first();
    await expect(ready).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(500);
    await page.locator('[data-act="menu"]').first().click();
    await expect(page.locator('.level-card').first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('a typed landing clearance gets a readback', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.locator('.level-card', { hasText: 'sunny afternoon' }).first().click();
  const strip = page.locator('.strip.arrival').first();
  await expect(strip).toBeVisible({ timeout: 15_000 });
  const callsign = await page.evaluate(() => {
    const app = (window as any).__atc;
    return app.game.aircraft.find((a: any) => a.kind === 'arrival').callsign as string;
  });
  const input = page.locator('form.tx input');
  await input.fill(`${callsign} runway 27 cleared to land`);
  await input.press('Enter');
  await expect(page.locator('.log')).toContainText(/cleared to land/i);
  const cleared = await page.evaluate(
    (cs) => (window as any).__atc.game.aircraft.find((a: any) => a.callsign === cs).landingCleared,
    callsign,
  );
  expect(cleared).toBe(true);
  expect(errors).toEqual([]);
});

test('a typed taxi with a hold short of a taxiway stops there and the strip offers "continue taxiing"', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.locator('.level-card', { hasText: 'sunny afternoon' }).first().click();
  await expect(page.locator('.strip').first()).toBeVisible({ timeout: 15_000 });
  const callsign = await page.evaluate(() => {
    const g = (window as any).__atc.game;
    return (g.spawnDeparture() ?? g.aircraft.find((a: any) => a.kind === 'departure' && a.waitReason === 'stand')).callsign as string;
  });
  const input = page.locator('form.tx input');
  await input.fill(`${callsign} runway 27 taxi via B, hold short of B3`);
  await input.press('Enter');
  await expect(page.locator('.log')).toContainText(/hold short of taxiway B3/i);
  await page.locator('[data-speed="4"]').click();
  const button = page.locator(`.strip [data-cs="${callsign}"][data-cmd="continueTaxi"]`);
  await expect(button).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.log')).toContainText(/holding short of taxiway B3/i);
  await button.click();
  await expect(page.locator('.log')).toContainText(/continue taxiing/i);
  expect(errors).toEqual([]);
});

test('help overlay opens and closes', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  await page.locator('[data-act="help"]').click();
  await expect(page.locator('.overlay')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.overlay')).toBeHidden();
});

test('after a shift ends, the replay plays the last moments back and returns to the results', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  await page.locator('[data-speed="4"]').click();
  await expect(page.locator('.strip').first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(3000);
  // End the shift as an incident would.
  await page.evaluate(() => {
    (window as any).__atc.game.over = { reason: 'Test incident', detail: 'Ended by the test.', callsigns: [] };
  });
  const replay = page.locator('[data-act="replay"]');
  await expect(replay).toBeVisible();
  await replay.click();
  await expect(page.locator('.replay-bar')).toBeVisible();
  await expect(page.locator('.overlay')).toBeHidden();
  const t0 = await page.evaluate(() => (window as any).__atc.game.t);
  await page.waitForTimeout(600);
  const t1 = await page.evaluate(() => (window as any).__atc.game.t);
  expect(t1).toBeGreaterThan(t0);
  // Instructions are refused while watching.
  await page.locator('.tx input').fill('go around');
  await page.locator('.tx input').press('Enter');
  await expect(page.locator('.feedback')).toContainText('replay');
  await page.locator('[data-act="replayexit"]').click();
  await expect(page.locator('.replay-bar')).toHaveCount(0);
  await expect(page.locator('.card.end')).toBeVisible();
  expect(errors).toEqual([]);
});

test('after panning away, "Back to airport", Home and Esc glide back to the airport', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  const pill = page.locator('.home-pill');
  await expect(pill).toBeHidden();
  const box = (await page.locator('.map canvas').boundingBox())!;
  const drag = async () => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) await page.mouse.move(box.x + box.width / 2 - i * box.width * 0.4, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
  };
  await drag();
  await expect(pill).toBeVisible();
  await pill.click();
  await expect(pill).toBeHidden();
  await drag();
  await expect(pill).toBeVisible();
  await page.keyboard.press('Home');
  await expect(pill).toBeHidden();
  await drag();
  await expect(pill).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pill).toBeHidden();
});

test('a shift in progress survives a reload: Continue picks it up, Discard and Reset progress remove it', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  await page.keyboard.press('4');
  await expect(page.locator('.strip.arrival')).toHaveCount(1, { timeout: 30_000 });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('l');
  const before = await page.evaluate(() => {
    const g = (window as any).__atc.game;
    return { t: g.t, inputs: g.inputs.length };
  });
  await page.locator('[data-act="menu"]').click();
  await page.reload();
  await expect(page.locator('.resume')).toBeVisible();
  await page.locator('[data-rs="continue"]').click();
  const after = await page.evaluate(() => {
    const g = (window as any).__atc.game;
    return { t: g.t, inputs: g.inputs.length, cleared: g.aircraft.some((a: any) => a.landingCleared) };
  });
  expect(after.inputs).toBe(before.inputs);
  expect(after.t).toBeGreaterThanOrEqual(before.t);
  expect(after.cleared).toBe(true);
  await expect(page.locator('.feedback')).toContainText('continued where you left it');
  await page.locator('[data-act="menu"]').click();
  await page.locator('[data-rs="discard"]').click();
  await expect(page.locator('.resume')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.resume')).toHaveCount(0);
  await page.locator('#opt-reset').click();
  await page.locator('#opt-reset').click();
  expect(await page.evaluate(() => localStorage.getItem('tower-atc-best'))).toBeNull();
});

test('Menu and the browser Back button keep the shift: Continue and Forward return to it', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(0).click(); // the tutorial is kept too
  await page.waitForTimeout(500);
  const t0 = await page.evaluate(() => (window as any).__atc.game.t);
  await page.locator('[data-act="menu"]').click();
  await expect(page.locator('.resume')).toBeVisible();
  await page.locator('[data-rs="continue"]').click();
  await expect(page.locator('.map canvas')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__atc.game.t)).toBeGreaterThanOrEqual(t0);
  await page.goBack();
  await expect(page.locator('.resume')).toBeVisible();
  await page.goForward();
  await expect(page.locator('.map canvas')).toBeVisible();
  await expect(page.locator('.feedback')).toContainText('continued');
});

test('radio box autocomplete: Tab completes the callsign, "ctl" + Enter sends the full landing clearance', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.locator('.level-card', { hasText: 'sunny afternoon' }).first().click();
  await expect(page.locator('.strip.arrival').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-speed="0"]').first().click();
  const callsign = await page.evaluate(() => (window as any).__atc.game.aircraft.find((a: any) => a.kind === 'arrival').callsign as string);
  const input = page.locator('form.tx input');
  const list = page.locator('.suggest');
  await input.focus();
  await expect(list).toBeVisible();
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  await input.pressSequentially(callsign.slice(0, 4));
  await expect(list.locator('[role=option]').first()).toBeVisible();
  // Pick this arrival's row with the arrows (other flights may share the prefix), then Tab fills it in.
  const rows = await list.locator('[role=option] b').allTextContents();
  for (let i = 0; i < rows.indexOf(callsign); i++) await input.press('ArrowDown');
  await input.press('Tab');
  await expect(input).toHaveValue(`${callsign} `);
  await expect(input).toBeFocused();
  await expect(list).toContainText('cleared to land');
  await input.pressSequentially('ctl');
  await expect(list.locator('.active')).toContainText('runway 27, cleared to land');
  await input.press('Enter');
  await expect(page.locator('.log')).toContainText(/cleared to land/i);
  await expect(input).toHaveValue('');
  const cleared = await page.evaluate((cs) => (window as any).__atc.game.byCallsign(cs).landingCleared, callsign);
  expect(cleared).toBe(true);
  // Esc closes the list first, then leaves the field.
  await input.pressSequentially(callsign.slice(0, 3));
  await input.press('Escape');
  await expect(list).toBeHidden();
  await expect(input).toBeFocused();
  expect(errors).toEqual([]);
});

test('keyboard: pick an exit with the arrows on final, R assigns it, and the strip and popup show it', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.locator('.level-card', { hasText: 'sunny afternoon' }).first().click();
  await expect(page.locator('.strip.arrival').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-speed="0"]').first().click();
  const cs = await page.evaluate(() => (window as any).__atc.game.aircraft.find((a: any) => a.kind === 'arrival').callsign as string);
  for (let i = 0; i < 6 && (await page.evaluate(() => (window as any).__atc.selected)) !== cs; i++) await page.keyboard.press('ArrowDown');
  const popup = page.locator('.popup');
  await expect(popup).toBeVisible();
  const chips = popup.locator('.pp-exits .cmd');
  const names = await chips.allTextContents();
  const before = (await popup.locator('.pp-exits .picked').textContent())!.replace(/R$/, '');
  await page.keyboard.press('ArrowRight');
  const want = names.map((n) => n.replace(/R$/, ''))[(names.findIndex((n) => n.startsWith(before)) + 1) % names.length];
  await expect(popup.locator('.pp-exits .picked')).toHaveText(new RegExp(`^${want}`));
  await page.keyboard.press('r');
  await expect(page.locator('.log')).toContainText(new RegExp(`turn (left|right) ${want}`, 'i'));
  expect(await page.evaluate((c) => (window as any).__atc.game.byCallsign(c).assignedExit, cs)).toBe(want);
  await expect(popup.locator('.pp-exits .assigned')).toHaveText(new RegExp(`^${want}`));
  await expect(page.locator('.strip.arrival', { hasText: cs })).toContainText(`exit ${want}`);
  expect(errors).toEqual([]);
});

test('strip offers full length / intersection, and a taxiing departure can be moved to an intersection ahead', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.locator('.level-card', { hasText: 'sunny afternoon' }).first().click();
  await page.locator('[data-speed="4"]').first().click();
  await expect(page.locator('.strip.departure .pp-entry').first()).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-speed="0"]').first().click();
  const strip = page.locator('.strip.departure', { has: page.locator('.pp-entry') }).first();
  const cs = (await strip.locator('.s-cs').textContent())!.trim();
  await expect(strip.locator('.pp-entry')).toBeVisible();
  await expect(strip.locator('.pp-entry .cmd', { hasText: 'Full length' })).toBeVisible();
  await strip.locator('.pp-entry .cmd', { hasText: 'Full length' }).click();
  await expect(page.locator('.log')).toContainText(/runway 27, taxi via/i);
  // Let it roll, then change to B2 from the strip.
  await page.locator('[data-speed="1"]').first().click();
  await expect.poll(() => page.evaluate((c) => (window as any).__atc.game.byCallsign(c).speed, cs)).toBeGreaterThan(3);
  await page.locator('[data-speed="0"]').first().click();
  const row = page.locator('.strip.departure', { hasText: cs });
  await expect(row.locator('.pp-entry .cmd', { hasText: 'B2' })).toBeVisible();
  await row.locator('.pp-entry .cmd', { hasText: 'B2' }).click();
  await expect(page.locator('.log')).toContainText(/runway 27 at B2, taxi via/i);
  expect(await page.evaluate((c) => (window as any).__atc.game.byCallsign(c).entry?.name, cs)).toBe('B2');
  await expect(row).toContainText('at B2');
  expect(errors).toEqual([]);
});
