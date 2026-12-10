import { expect, test } from '@playwright/test';

test('two players connect peer to peer and split Tower and Ground', async ({ browser }) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const host = await ctxA.newPage();
  const guest = await ctxB.newPage();
  const errors: string[] = [];
  for (const p of [host, guest]) p.on('pageerror', (e) => errors.push(e.message));
  // Keep the test offline: the relay Worker is unreachable, so the game must fall back to a direct link.
  for (const p of [host, guest]) await p.route('https://jetway.h0ld.me/**', (r) => r.abort());

  await host.goto('/');
  await host.locator('[data-mp=host]').click();
  await host.locator('.mp-level').selectOption('san-day');
  await host.locator('.mp-role').selectOption('tower');
  await host.locator('[data-mpx=invite]').click();
  const invite = host.locator('.mp-code');
  await expect(invite).toHaveValue(/^ATC1\./, { timeout: 15_000 });

  await guest.goto('/');
  await guest.locator('[data-mp=join]').click();
  await guest.locator('.mp-invite').fill(await invite.inputValue());
  await guest.locator('[data-mpx=reply]').click();
  const reply = guest.locator('.mp-code');
  await expect(reply).toHaveValue(/^ATC1\./, { timeout: 15_000 });

  await host.locator('.mp-reply').fill(await reply.inputValue());
  await host.locator('[data-mpx=connect]').click();

  await expect(host.locator('.role-badge')).toHaveText(/Tower/, { timeout: 20_000 });
  await expect(guest.locator('.role-badge')).toHaveText(/Ground/, { timeout: 20_000 });
  // Both browsers are on this machine, so they connect directly and say so.
  await expect.poll(async () => host.evaluate(() => (window as any).__atc.game.log.some((m: any) => /Connected directly/.test(m.text))), { timeout: 10_000 }).toBe(true);

  // The info screen shows the link: direct, with a measured round trip and no addresses.
  await guest.locator('body').press('i');
  const info = guest.locator('.card.info');
  await expect(info).toContainText('Joined');
  await expect(info.locator('dd', { hasText: /^direct$/ })).toBeVisible({ timeout: 10_000 });
  await expect(info).toContainText(/\d+ ms/, { timeout: 10_000 });
  await expect(info.locator('.info-sec', { hasText: 'Multiplayer' })).not.toContainText(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
  await guest.keyboard.press('Escape');

  // Ground (the guest) taxis the first departure; the host's simulation carries it out.
  const taxi = guest.locator('.strip .cmd-taxi').first();
  await expect(taxi).toBeVisible({ timeout: 30_000 });
  await taxi.dispatchEvent('pointerdown', { button: 0 });
  await expect
    .poll(async () => host.evaluate(() => (window as any).__atc.game.log.some((m: any) => m.who === 'atc' && m.by === 'ground')), { timeout: 10_000 })
    .toBe(true);
  // Ground has no runway buttons; Tower has no taxi buttons.
  await expect(guest.locator('.strip .cmd-clearLand')).toHaveCount(0);
  await expect(host.locator('.strip .cmd-taxi')).toHaveCount(0);
  // The guest mirrors the host's clock.
  const [tHost, tGuest] = await Promise.all([host.evaluate(() => (window as any).__atc.game.t), guest.evaluate(() => (window as any).__atc.game.t)]);
  expect(Math.abs(tHost - tGuest)).toBeLessThan(2);
  // ...and plays it back smoothly: the guest's clock moves on nearly every frame, not only when a snapshot lands.
  const moved = await guest.evaluate(
    () =>
      new Promise<number>((done) => {
        const g = (window as any).__atc.game;
        let last = g.t;
        let n = 0;
        let changed = 0;
        const tick = () => {
          if (g.t !== last) changed++;
          last = g.t;
          if (++n < 60) requestAnimationFrame(tick);
          else done(changed / n);
        };
        requestAnimationFrame(tick);
      }),
  );
  expect(moved).toBeGreaterThan(0.8);
  expect(errors).toEqual([]);
  await ctxA.close();
  await ctxB.close();
});

test('connection settings keep an own TURN relay in this browser', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-mp=join]').click();
  await page.locator('.mp-relay summary').click();
  await page.locator('.mp-turn-urls').fill('stun:wrong.example');
  await page.locator('.mp-turn-user').fill('me');
  await page.locator('.mp-turn-pass').fill('pw');
  await page.locator('[data-mpx=relay-save]').click();
  await expect(page.locator('.mp-relay-status')).toHaveText(/not a TURN address/);
  await page.locator('.mp-turn-urls').fill('turn:relay.example:3478');
  await page.locator('[data-mpx=relay-save]').click();
  await expect(page.locator('.mp-relay-status')).toHaveText(/Saved/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('atc.customRelay')!).urls)).toBe('turn:relay.example:3478');
  await page.locator('[data-mpx=relay-clear]').click();
  expect(await page.evaluate(() => localStorage.getItem('atc.customRelay'))).toBeNull();
});

test('after the link is lost, the host invites the partner back into the running shift', async ({ browser }) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const host = await ctxA.newPage();
  const guest = await ctxB.newPage();
  const errors: string[] = [];
  for (const p of [host, guest]) p.on('pageerror', (e) => errors.push(e.message));
  for (const p of [host, guest]) await p.route('https://jetway.h0ld.me/**', (r) => r.abort());

  /** Exchange the two codes; the host dialog must already be showing its invite button. */
  const pair = async () => {
    await host.locator('[data-mpx=invite]').click();
    const invite = host.locator('.mp-code');
    await expect(invite).toHaveValue(/^ATC1\./, { timeout: 15_000 });
    await guest.locator('.mp-invite').fill(await invite.inputValue());
    await guest.locator('[data-mpx=reply]').click();
    const reply = guest.locator('.mp-code');
    await expect(reply).toHaveValue(/^ATC1\./, { timeout: 15_000 });
    await host.locator('.mp-reply').fill(await reply.inputValue());
    await host.locator('[data-mpx=connect]').click();
  };

  await host.goto('/');
  await host.locator('[data-mp=host]').click();
  await host.locator('.mp-level').selectOption('san-day');
  await host.locator('.mp-role').selectOption('tower');
  await guest.goto('/');
  await guest.locator('[data-mp=join]').click();
  await pair();
  await expect(guest.locator('.role-badge')).toHaveText(/Ground/, { timeout: 20_000 });

  // The link drops for good (the data channel closes on both ends).
  await guest.evaluate(() => (window as any).__atc.net.link.dc.close());
  await expect(host.locator('.mp-dialog h2')).toHaveText('Connection lost', { timeout: 10_000 });
  await expect(guest.locator('.mp-dialog h2')).toHaveText('Connection lost', { timeout: 10_000 });
  // The host keeps the shift running meanwhile, with its radio log.
  const tBefore = await host.evaluate(() => (window as any).__atc.game.t);
  const callsBefore = await host.evaluate(() => (window as any).__atc.game.log.length);

  // Dismissed, the dialog comes back from the top bar's Reconnect button.
  await host.locator('.mp-dialog [data-mpx=close]').click();
  await expect(host.locator('.mp-dialog')).toHaveCount(0);
  await host.locator('[data-reconnect]').click();
  await expect(host.locator('.mp-dialog h2')).toHaveText('Connection lost');
  await host.locator('[data-mpx=again]').click();
  await expect(host.locator('.mp-dialog h2')).toHaveText('Invite your partner back');
  await guest.locator('[data-mpx=again]').click();
  await pair();

  await expect(guest.locator('.role-badge')).toHaveText(/^Ground$/, { timeout: 20_000 });
  await expect(host.locator('.role-badge')).toHaveText(/^Tower$/);
  // Same shift, not a new one: the clock carried on, and the guest has the whole radio log again.
  await expect.poll(async () => guest.evaluate(() => (window as any).__atc.game.t), { timeout: 10_000 }).toBeGreaterThan(tBefore);
  await expect
    .poll(async () => guest.evaluate(() => (window as any).__atc.game.log.length), { timeout: 10_000 })
    .toBeGreaterThanOrEqual(callsBefore);
  await expect.poll(async () => guest.evaluate(() => (window as any).__atc.game.log.some((m: any) => /Ground is back on frequency/.test(m.text))), { timeout: 10_000 }).toBe(true);
  expect(errors).toEqual([]);
  await ctxA.close();
  await ctxB.close();
});

test('a solo shift takes on a partner mid-shift, and the two swap positions by agreement', async ({ browser }) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const host = await ctxA.newPage();
  const guest = await ctxB.newPage();
  const errors: string[] = [];
  for (const p of [host, guest]) p.on('pageerror', (e) => errors.push(e.message));
  for (const p of [host, guest]) await p.route('https://jetway.h0ld.me/**', (r) => r.abort());
  const log = (p: typeof host, re: RegExp) => p.evaluate((src) => (window as any).__atc.game.log.some((m: any) => new RegExp(src).test(m.text)), re.source);

  // A solo shift, already under way.
  await host.goto('/');
  await host.locator('.level-card').nth(1).click();
  await host.locator('[data-speed="4"]').click();
  await expect(host.locator('.strip').first()).toBeVisible({ timeout: 15_000 });
  const tSolo = await host.evaluate(() => (window as any).__atc.game.t);

  // The quick settings panel has the multiplayer controls.
  await host.locator('.qs-btn').click();
  await expect(host.locator('.quick-settings [data-qs=multiplayer]')).toContainText('on your own');
  await host.locator('.quick-settings [data-partner=invite]').click();
  await expect(host.locator('.quick-settings')).toBeHidden();
  await expect(host.locator('.mp-dialog h2')).toHaveText('Invite a partner');
  await host.locator('.mp-role').selectOption('ground');
  await host.locator('[data-mpx=invite]').click();
  const invite = host.locator('.mp-code');
  await expect(invite).toHaveValue(/^ATC1\./, { timeout: 15_000 });
  await guest.goto('/');
  await guest.locator('[data-mp=join]').click();
  await guest.locator('.mp-invite').fill(await invite.inputValue());
  await guest.locator('[data-mpx=reply]').click();
  const reply = guest.locator('.mp-code');
  await expect(reply).toHaveValue(/^ATC1\./, { timeout: 15_000 });
  await host.locator('.mp-reply').fill(await reply.inputValue());
  await host.locator('[data-mpx=connect]').click();

  await expect(host.locator('.role-badge')).toHaveText(/^Ground$/, { timeout: 20_000 });
  await expect(guest.locator('.role-badge')).toHaveText(/^Tower$/, { timeout: 20_000 });
  // The same shift carried on: the guest's clock is past where the solo shift already was.
  await expect.poll(() => guest.evaluate(() => (window as any).__atc.game.t), { timeout: 10_000 }).toBeGreaterThan(tSolo);
  await expect.poll(() => log(guest, /second controller joined the shift and works Tower/), { timeout: 10_000 }).toBe(true);
  await expect(host.locator('.freq')).toHaveText('GND');

  // The guest asks to swap; the host says no (Escape).
  await guest.locator('.qs-btn').click();
  const swapBtn = guest.locator('.quick-settings [data-partner=swap]');
  await expect(swapBtn).toHaveText('Swap: I work Ground');
  await swapBtn.click();
  await expect(swapBtn).toBeDisabled();
  await expect(host.locator('.swap-dialog')).toContainText('You would work Tower');
  await host.keyboard.press('Escape');
  await expect(guest.locator('.feedback')).toContainText('keep the positions', { timeout: 10_000 });
  await expect(swapBtn).toBeEnabled();
  await expect(host.locator('.role-badge')).toHaveText(/^Ground$/);

  // Asked again, the host agrees: the host makes the change and both sides follow.
  await swapBtn.click();
  await host.locator('.swap-dialog [data-mpx=accept]').click();
  await expect(host.locator('.role-badge')).toHaveText(/^Tower$/, { timeout: 10_000 });
  await expect(guest.locator('.role-badge')).toHaveText(/^Ground$/, { timeout: 10_000 });
  await expect(guest.locator('.quick-settings .partner-status')).toContainText('You work Ground, your partner Tower');
  await expect(host.locator('.freq')).toHaveText(/^TWR/);
  await expect.poll(() => log(guest, /swapped positions/), { timeout: 10_000 }).toBe(true);
  // The host now refuses Ground's instructions from the guest's side and accepts its own Tower ones.
  expect(await host.evaluate(() => (window as any).__atc.net.guestRole)).toBe('ground');

  // The host asks for a fresh link: the guest is offered a rejoin, and the shift carries on.
  // (From the position badge in the top bar this time.)
  await host.locator('[data-partner-open]').click();
  await host.locator('.partner-dialog [data-partner=restart]').click();
  await expect(host.locator('.mp-dialog h2')).toHaveText('Invite your partner back');
  await expect(guest.locator('.mp-dialog h2')).toHaveText('Connection lost', { timeout: 15_000 });
  await host.locator('[data-mpx=invite]').click();
  await expect(invite).toHaveValue(/^ATC1\./, { timeout: 15_000 });
  await guest.locator('[data-mpx=again]').click();
  await guest.locator('.mp-invite').fill(await invite.inputValue());
  await guest.locator('[data-mpx=reply]').click();
  await expect(reply).toHaveValue(/^ATC1\./, { timeout: 15_000 });
  await host.locator('.mp-reply').fill(await reply.inputValue());
  await host.locator('[data-mpx=connect]').click();
  // Back with the positions as swapped.
  await expect(guest.locator('.role-badge')).toHaveText(/^Ground$/, { timeout: 20_000 });
  await expect(host.locator('.role-badge')).toHaveText(/^Tower$/);
  expect(errors).toEqual([]);
  await ctxA.close();
  await ctxB.close();
});
