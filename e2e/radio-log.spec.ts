import { expect, type Page, test } from '@playwright/test';

// The radio log can be read back: scrolling up holds the view still while new calls arrive,
// a "new" control jumps to the latest, and Page Up / Page Down / End do the same from the keyboard.

/** Adds radio calls straight to the log (the game is paused, so nothing else writes to it). */
async function addCalls(page: Page, n: number, from = 0): Promise<void> {
  await page.evaluate(
    ([n, from]) => {
      const g = (window as any).__atc.game;
      for (let i = 0; i < n; i++) g.log.push({ t: g.time, who: 'pilot', callsign: 'TST1', text: `test call ${from + i}` });
    },
    [n, from],
  );
}

const logState = (page: Page) =>
  page.locator('.log').evaluate((l) => ({ top: Math.round(l.scrollTop), max: Math.round(l.scrollHeight - l.clientHeight) }));

async function startPaused(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  await page.locator('[data-speed="0"]').click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

test('scrolling back holds the radio log still, and End returns to the latest', async ({ page }) => {
  await startPaused(page);
  await addCalls(page, 80);
  await expect(page.locator('.log .msg', { hasText: 'test call 79' })).toBeVisible();
  const jump = page.locator('.log-jump');
  await expect(jump).toBeHidden();

  await page.keyboard.press('PageUp');
  await page.keyboard.press('PageUp');
  const held = await logState(page);
  expect(held.top).toBeLessThan(held.max - 50);
  await expect(jump).toBeVisible();

  // New calls do not move the view; the control counts them.
  await addCalls(page, 5, 80);
  await expect(jump).toContainText('5 new');
  const after = await logState(page);
  expect(Math.abs(after.top - held.top)).toBeLessThan(2);

  await page.keyboard.press('End');
  await expect(jump).toBeHidden();
  const end = await logState(page);
  expect(end.max - end.top).toBeLessThan(16);
  await expect(page.locator('.log .msg', { hasText: 'test call 84' })).toBeInViewport();

  // Following again: the next call scrolls into view by itself.
  await addCalls(page, 1, 85);
  await expect(page.locator('.log .msg', { hasText: 'test call 85' })).toBeInViewport();
});

test('the mouse wheel scrolls the log back and the jump control returns to the latest', async ({ page }) => {
  await startPaused(page);
  await addCalls(page, 80);
  await expect(page.locator('.log .msg', { hasText: 'test call 79' })).toBeVisible();
  await page.locator('.log').hover();
  await page.mouse.wheel(0, -600);
  await expect(page.locator('.log-jump')).toBeVisible();
  // Several frames pass: the view is not yanked back down.
  const held = await logState(page);
  await page.waitForTimeout(500);
  expect((await logState(page)).top).toBe(held.top);
  await page.locator('.log-jump').click();
  await expect(page.locator('.log-jump')).toBeHidden();
  await expect(page.locator('.log .msg', { hasText: 'test call 79' })).toBeInViewport();
});

test('phone: the Radio tab scrolls back, and Page Up from the Strips tab opens it', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await startPaused(page);
  await addCalls(page, 60);
  await page.keyboard.press('PageUp');
  await expect(page.locator('.game')).toHaveClass(/tab-radio/);
  await expect(page.locator('.log .msg', { hasText: 'test call 59' })).toBeInViewport();
  await page.locator('.log').evaluate((l) => {
    l.scrollTop = 0;
  });
  await expect(page.locator('.log-jump')).toBeVisible();
  await addCalls(page, 3, 60);
  await expect(page.locator('.log-jump')).toContainText('3 new');
  expect((await logState(page)).top).toBe(0);
  await page.locator('.log-jump').tap();
  await expect(page.locator('.log .msg', { hasText: 'test call 62' })).toBeInViewport();
  // The control belongs to the Radio tab only.
  await page.locator('[data-tab=strips]').tap();
  await expect(page.locator('.log-jump')).toBeHidden();
  await ctx.close();
});
