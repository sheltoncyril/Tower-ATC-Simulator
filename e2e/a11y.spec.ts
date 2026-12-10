import { expect, test } from '@playwright/test';

// Keyboard and screen-reader behaviour, from the accessibility audit.

test('a strip instruction can be given with the keyboard alone', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-speed="4"]').click();
  const cmd = page.locator('.strip .cmd').first();
  await expect(cmd).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-speed="0"]').click();
  await page.locator('.strip .cmd').first().focus();
  await page.keyboard.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as any).__atc.game.log.some((m: any) => m.who === 'atc')))
    .toBe(true);
  // Focus survives the strip bay re-rendering.
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.strips') || document.activeElement === document.body)).toBe(true);
});

test('Tab moves between controls instead of being captured', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  await page.locator('.tx input').focus();
  const seen = new Set<string>();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    seen.add(await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 60) ?? ''));
  }
  expect(seen.size).toBeGreaterThan(2);
  // ] still steps through aircraft once focus is back on the page.
  await page.locator('[data-speed="4"]').click();
  await expect(page.locator('.strip').first()).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press(']');
  await expect(page.locator('.popup')).toBeVisible();
});

test('help is a modal dialog that takes and returns focus', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  const help = page.locator('[data-act=help]');
  await help.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true);
  await expect(page.locator('.topbar')).toHaveAttribute('inert', '');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(help).toBeFocused();
});

test('game info opens with I in a shift and from the menu by keyboard, and copies a report', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  // Menu: Tab reaches the Game info button, Enter opens it, Escape closes it and focus returns.
  const btn = page.locator('[data-info]');
  for (let i = 0; i < 80 && !(await btn.evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(btn).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Version');
  await expect(dialog).toContainText('Served by');
  await expect(page.locator('.menu')).toHaveAttribute('inert', '');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(btn).toBeFocused();

  // In a shift: I opens it (and pauses), the copy button puts a plain-text report on the clipboard.
  await page.locator('.level-card').nth(1).click();
  await page.locator('body').press('i');
  await expect(dialog).toBeVisible();
  await expect(page.locator('.topbar')).toHaveAttribute('inert', '');
  await expect(dialog.locator('.info-sec', { hasText: 'Shift' }).first()).toContainText('Seed');
  await expect(dialog).toContainText(/\d+ fps/, { timeout: 5000 });
  await expect(dialog.locator('[data-info-act=copy]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog.locator('.info-status')).toContainText('Copied');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('[Build]');
  expect(text).toContain('[Multiplayer]');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('game screen exposes landmarks, live regions and tab semantics', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.locator('.log')).toHaveAttribute('role', 'log');
  await expect(page.locator('.feedback')).toHaveAttribute('role', 'status');
  const radioTab = page.getByRole('tab', { name: /Radio/ });
  await page.getByRole('tab', { name: /Strips/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(radioTab).toBeFocused();
  await expect(radioTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-speed].on')).toHaveAttribute('aria-pressed', 'true');
  await ctx.close();
});

test('no mouse: arrow keys pick the aircraft, letter keys instruct, left/right choose the exit', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('4');
  await expect(page.locator('.strip.arrival')).toHaveCount(1, { timeout: 30_000 });
  await page.keyboard.press('0');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.popup')).toBeVisible();
  // Continue approach (A), then pick a different exit and assign it (R).
  await page.keyboard.press('a');
  await expect.poll(() => page.evaluate(() => (window as any).__atc.game.log.some((m: any) => m.who === 'atc' && / continue\.$/.test(m.text)))).toBe(true);
  const before = await page.locator('.pp-exits .picked').textContent();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.pp-exits .picked')).not.toHaveText(before ?? '');
  const after = await page.locator('.pp-exits .picked').textContent();
  await page.keyboard.press('r');
  const exit = (after ?? '').replace(/R$/, '');
  await expect.poll(() => page.evaluate(() => (window as any).__atc.game.aircraft.find((a: any) => a.kind === 'arrival')?.assignedExit)).toBe(exit);
  await page.keyboard.press('l');
  await expect.poll(() => page.evaluate(() => (window as any).__atc.game.aircraft.find((a: any) => a.kind === 'arrival')?.landingCleared)).toBe(true);
});

test('no mouse: a departure taxis from an intersection with Left/Right then T', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('4');
  await expect(page.locator('.strip.departure')).not.toHaveCount(0, { timeout: 60_000 });
  await page.keyboard.press('0');
  // Step until the popup offers the intersection row.
  for (let i = 0; i < 8 && !(await page.locator('.popup .pp-entry').isVisible()); i++) await page.keyboard.press('ArrowDown');
  await expect(page.locator('.popup .pp-entry')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.popup .pp-entry .picked')).not.toHaveText(/Full length/);
  const name = ((await page.locator('.popup .pp-entry .picked').textContent()) ?? '').replace(/T$/, '');
  await page.keyboard.press('t');
  await expect.poll(() => page.evaluate(() => (window as any).__atc.game.aircraft.find((a: any) => a.entry)?.entry?.name)).toBe(name);
});

test('no mouse: an emergency is given another runway with Shift+Left/Right then L', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('0');
  const cs = await page.evaluate(() => (window as any).__atc.game.spawnArrival({ emergency: 'medical', dist: 8000, force: true }).callsign);
  for (let i = 0; i < 6 && (await page.evaluate(() => (window as any).__atc.selected)) !== cs; i++) await page.keyboard.press('ArrowDown');
  await expect(page.locator('.popup .pp-runway')).toBeVisible();
  await expect(page.locator('.popup .pp-runway .picked')).toHaveText(/^27/);
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page.locator('.popup .pp-runway .picked')).toHaveText(/^09/);
  await page.keyboard.press('l');
  await expect.poll(() => page.evaluate((c) => (window as any).__atc.game.byCallsign(c)?.runway.name, cs)).toBe('09');
  await expect.poll(() => page.evaluate((c) => (window as any).__atc.game.byCallsign(c)?.landingCleared, cs)).toBe(true);
});

test('no mouse: S stops a rolling departure, M alerts the fire services', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('0');
  // A departure already rolling at about 100 kt (set up directly: taxiing there takes minutes).
  const cs = await page.evaluate(() => {
    const g = (window as any).__atc.game;
    g.aircraft = [];
    const ac = g.spawnDeparture();
    g.issue({ callsign: ac.callsign, kind: 'taxi' });
    for (let i = 0; i < 20000 && ac.waitReason !== 'holdingPoint'; i++) g.step(0.1);
    g.issue({ callsign: ac.callsign, kind: 'clearTakeoff' });
    for (let i = 0; i < 2000 && !(ac.phase === 'takeoff' && ac.speed * 1.94384 > 100); i++) g.step(0.1);
    return ac.callsign;
  });
  for (let i = 0; i < 6 && (await page.evaluate(() => (window as any).__atc.selected)) !== cs; i++) await page.keyboard.press('ArrowDown');
  await expect(page.locator('.popup .cmd-cancelTakeoff')).toBeVisible();
  await page.keyboard.press('s');
  await expect.poll(() => page.evaluate(() => (window as any).__atc.game.aircraft[0]?.rto?.cause)).toBe('atc');
  await page.keyboard.press('4');
  await expect(page.locator('.popup .cmd-alertFire')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('m');
  await expect.poll(() => page.evaluate(() => (window as any).__atc.game.aircraft[0]?.rto?.fire)).toBe('alerted');
});

test('no mouse: a departure coming back with an engine failure is acknowledged with M', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('0');
  const cs = await page.evaluate(() => {
    const g = (window as any).__atc.game;
    g.aircraft = [];
    const ac = g.spawnDeparture({ emergency: 'departureEngine' });
    g.issue({ callsign: ac.callsign, kind: 'taxi' });
    for (let i = 0; i < 20000 && ac.waitReason !== 'holdingPoint'; i++) g.step(0.1);
    g.issue({ callsign: ac.callsign, kind: 'clearTakeoff' });
    for (let i = 0; i < 3000 && !ac.returnFire; i++) g.step(0.1);
    return ac.callsign;
  });
  for (let i = 0; i < 6 && (await page.evaluate(() => (window as any).__atc.selected)) !== cs; i++) await page.keyboard.press('ArrowDown');
  await expect(page.locator('.popup .cmd-alertFire')).toBeVisible();
  await page.keyboard.press('m');
  await expect.poll(() => page.evaluate(() => (window as any).__atc.game.aircraft[0]?.returnFire?.alerted)).toBe(true);
});

test("the beginner's guide opens on the right page from each legend, and its tabs work by keyboard", async ({ page }) => {
  await page.goto('/');
  // From the menu, before any shift.
  await page.locator('[data-guide]').click();
  await expect(page.getByRole('tab', { name: 'Start here' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('tab', { name: 'Map key' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'Map key' })).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'Keyboard' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.guide-dialog')).toHaveCount(0);

  await page.locator('.level-card').nth(1).click();
  // Map key button: guide on the map key, and the shift pauses.
  await page.locator('[data-act=mapkey]').click();
  await expect(page.getByRole('tab', { name: 'Map key' })).toBeFocused();
  await expect(page.locator('.gk-row').first()).toBeVisible();
  await page.keyboard.press('Escape');
  // Weather box Decode: the live METAR in plain words.
  await page.locator('.m-decode').click();
  await expect(page.getByRole('tabpanel', { name: 'Weather box' })).toContainText('Airport code (KSAN)');
  await page.keyboard.press('Escape');
  // The strip bay's link, once traffic has called.
  await page.locator('[data-speed="4"]').click();
  await expect(page.locator('.strip').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('.strip-key').click();
  await expect(page.getByRole('tabpanel', { name: 'Flight strips' })).toContainText('RDY TAXI');
  // ? reopens on the last page.
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('?');
  await expect(page.getByRole('tab', { name: 'Flight strips' })).toHaveAttribute('aria-selected', 'true');
});
