import { expect, test } from '@playwright/test';

test('two players connect peer to peer and split Tower and Ground', async ({ browser }) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const host = await ctxA.newPage();
  const guest = await ctxB.newPage();
  const errors: string[] = [];
  for (const p of [host, guest]) p.on('pageerror', (e) => errors.push(e.message));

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
  expect(errors).toEqual([]);
  await ctxA.close();
  await ctxB.close();
});
