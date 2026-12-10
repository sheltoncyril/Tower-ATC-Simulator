import { expect, test } from '@playwright/test';

// A paused shift must never look frozen: a card says so until the player resumes.

test('pausing shows a card that Space, Enter, Esc or the button dismisses', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  const card = page.locator('.pause-card');
  await expect(card).toBeHidden();
  const speed = () => page.evaluate(() => (window as any).__atc.speedIdx as number);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  for (const key of ['Space', 'Enter', 'Escape']) {
    await page.keyboard.press('Space');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Paused');
    await page.keyboard.press(key);
    await expect(card).toBeHidden();
    expect(await speed()).toBe(1);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  }

  // The pause button too, then the Resume button; the clock goes back to the speed it was paused from.
  await page.locator('[data-speed="3"]').click();
  await page.locator('[data-speed="0"]').click();
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', { name: 'Resume' })).toBeFocused();
  await card.getByRole('button', { name: 'Resume' }).click();
  await expect(card).toBeHidden();
  expect(await speed()).toBe(3);
});

test('the guide pauses the shift and the card is waiting when it closes', async ({ page }) => {
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  await page.locator('[data-act=help]').click();
  await expect(page.locator('.pause-card')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('.pause-card')).toBeVisible();
});

test('the pause card fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  await page.locator('[data-speed="0"]').first().click();
  const box = await page.locator('.pause-card').boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await page.locator('.pause-card [data-act=resume]').click();
  await expect(page.locator('.pause-card')).toBeHidden();
});
