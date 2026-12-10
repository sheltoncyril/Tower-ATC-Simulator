import { expect, type Page, test } from '@playwright/test';

// Quick settings during a shift: a top bar button opens a panel with sound on / off, volume,
// pilot voices and display style. , and . step the volume, Shift + M turns sound off and on,
// and every change is kept in this browser.

async function startPaused(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  await page.locator('[data-speed="0"]').click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('tower-atc-settings') || '{}'));

test('quick settings change the volume, turn sound off and remember it', async ({ page }) => {
  await startPaused(page);
  const btn = page.locator('.qs-btn');
  const pop = page.locator('.quick-settings');
  await expect(pop).toBeHidden();

  await btn.click();
  await expect(pop).toBeVisible();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  const sound = pop.locator('.qs-sound');
  await expect(sound).toBeFocused();
  await expect(sound).toBeChecked();
  const range = pop.locator('.vp-range');
  await range.fill('40');
  await range.dispatchEvent('change');
  await expect(pop.locator('.vp-val')).toHaveText('40%');
  expect((await stored(page)).volume).toBe(0.4);

  // Sound off from the switch, and on again.
  await sound.uncheck();
  expect((await stored(page)).muted).toBe(true);
  await expect(btn).toHaveAttribute('aria-label', 'Quick settings, sound off');
  await sound.check();
  expect((await stored(page)).muted).toBe(false);

  // Pilot voices and display style apply at once.
  await pop.locator('.vp-voices').check();
  expect((await stored(page)).voices).toBe(true);
  await pop.locator('.qs-style-sel').selectOption('pixel');
  await expect(page.locator('html')).toHaveAttribute('data-style', 'pixel');
  expect((await stored(page)).style).toBe('pixel');
  await pop.locator('.qs-style-sel').selectOption('modern');

  // Escape closes the panel and gives focus back to the button.
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  await expect(btn).toBeFocused();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  // Keys: . up, , down, Shift + M sound off; the panel flashes up to show the change.
  await page.keyboard.press('.');
  await expect(pop).toBeVisible();
  await expect(pop.locator('.vp-val')).toHaveText('50%');
  await page.keyboard.press(',');
  await page.keyboard.press(',');
  await expect(pop.locator('.vp-val')).toHaveText('30%');
  await page.keyboard.press('Shift+M');
  await expect(sound).not.toBeChecked();
  expect(await stored(page)).toMatchObject({ muted: true, volume: 0.3 });
  await expect(pop).toBeHidden({ timeout: 4000 });

  // Turning the volume up turns sound back on; the setting survives a reload and shows in the menu.
  await page.keyboard.press('.');
  await expect(btn).toHaveAttribute('aria-label', 'Quick settings');
  await page.goto('/');
  await expect(page.locator('#opt-volume')).toHaveValue('40');
  await expect(page.locator('#opt-sound')).toBeChecked();
  await expect(page.locator('#opt-voices')).toBeChecked();
});

test('the radio box still sends with the quick settings panel in the page', async ({ page }) => {
  await startPaused(page);
  const input = page.locator('form.tx input');
  await input.fill('hello');
  await expect(input).toHaveValue('hello');
  await expect(page.locator('.quick-settings .vp-range')).not.toHaveValue('hello');
});

test('the quick settings panel fits a phone screen', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
  await startPaused(page);
  const btn = page.locator('.qs-btn');
  await expect(btn).toBeInViewport({ ratio: 1 });
  await btn.click();
  const box = await page.locator('.quick-settings').boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  // A tap elsewhere closes it.
  await page.locator('.map canvas').tap({ position: { x: 20, y: 300 } });
  await expect(page.locator('.quick-settings')).toBeHidden();
  await page.close();
});
