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

test('the 3D tower view opens and draws a scene', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.locator('.level-card', { hasText: 'sunny afternoon' }).first().click();
  await expect(page.locator('.strip').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-act=tower3d]').click();
  const box = page.locator('.tower3d');
  await expect(box).not.toHaveClass(/hidden/);
  await expect(page.locator('[data-act=tower3d]')).toHaveAttribute('aria-pressed', 'true');
  const canvas = box.locator('canvas');
  await expect(canvas).toBeVisible();
  // Let a few frames render, then check the picture is a real scene (sky, ground, runway),
  // not a blank or single-colour canvas.
  await page.waitForTimeout(1000);
  const png = await canvas.screenshot();
  const stats = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    // Skip the bottom quarter, where the caption overlays the picture.
    const d = ctx.getImageData(0, 0, c.width, Math.floor(c.height * 0.75)).data;
    let sky = 0;
    let ground = 0;
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, bl] = [d[i], d[i + 1], d[i + 2]];
      if (bl > r + 30 && bl > 120) sky++;
      else if (g > r && g > bl && g < 160) ground++;
    }
    const n = d.length / 4;
    return { sky: sky / n, ground: ground / n };
  }, png.toString('base64'));
  // A daytime scene at San Diego: blue sky above green ground, not a blank canvas.
  expect(stats.sky).toBeGreaterThan(0.1);
  expect(stats.ground).toBeGreaterThan(0.1);
  // Turning it off hides it again.
  await page.locator('[data-act=tower3d]').click();
  await expect(box).toHaveClass(/hidden/);
  expect(errors).toEqual([]);
});

test('if the 3D code is gone after a new release, the button says to reload', async ({ page }) => {
  // A tab opened before a deploy asks for the old file name, which GitHub Pages no longer has.
  await page.route('**/tower3d-*.js', (r) => r.fulfill({ status: 404, body: 'Not found' }));
  await page.goto('/');
  await page.locator('.level-card', { hasText: 'sunny afternoon' }).first().click();
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.locator('[data-act=tower3d]').click();
  await expect(page.locator('.feedback')).toContainText(/reload the page/i);
  await expect(page.locator('.tower3d')).toHaveClass(/hidden/);
});
