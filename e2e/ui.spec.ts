import { expect, type Page, test } from '@playwright/test';

/** Buttons whose visible text is empty (icon-only) must still have an accessible name. */
async function unnamedButtons(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('button')]
      .filter((b) => b.offsetParent !== null && !b.textContent?.trim() && !b.getAttribute('aria-label') && !b.title)
      .map((b) => b.outerHTML.slice(0, 80)),
  );
}

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test('icon-only buttons have accessible names in the menu and the game', async ({ page }) => {
  await page.goto('/');
  expect(await unnamedButtons(page)).toEqual([]);
  await page.locator('.level-card').nth(1).click();
  await expect(page.locator('canvas')).toBeVisible();
  expect(await unnamedButtons(page)).toEqual([]);
});

test('a shift can be chosen with the keyboard alone', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').first().focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.topbar')).toBeVisible();
});

test('phone-sized screens do not scroll sideways', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 375, height: 760 } });
  await page.goto('/');
  await expect(page.locator('.level-card').first()).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.locator('.level-card').nth(1).click();
  await expect(page.locator('canvas')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  // The radio input and transmit button stay on screen.
  const tx = await page.locator('.tx button[type=submit]').boundingBox();
  expect(tx && tx.x + tx.width).toBeLessThanOrEqual(375);
  await page.close();
});
