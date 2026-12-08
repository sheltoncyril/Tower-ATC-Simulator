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

// Every layout in src/styles/responsive.css, from small phones to ultrawide monitors.
const SCREENS = [
  { name: 'small phone', width: 360, height: 640, touch: true },
  { name: 'phone', width: 390, height: 844, touch: true },
  { name: 'phone landscape', width: 844, height: 390, touch: true },
  { name: 'tablet portrait', width: 810, height: 1080, touch: true },
  { name: 'tablet landscape', width: 1080, height: 810, touch: true },
  { name: 'laptop', width: 1280, height: 720, touch: false },
  { name: 'ultrawide', width: 2560, height: 1080, touch: false },
];

for (const s of SCREENS) {
  test(`game is fully usable on a ${s.name} (${s.width}x${s.height})`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, hasTouch: s.touch, isMobile: s.touch && s.width < 900 });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await page.locator('.level-card').nth(1).click();
    await page.locator('[data-speed="4"]').click();
    await expect(page.locator('.strip').first()).toBeVisible({ timeout: 20_000 });
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    // The map keeps a usable share of the screen, and the radio input and a command stay reachable.
    const map = (await page.locator('.map').boundingBox())!;
    expect(map.height).toBeGreaterThanOrEqual(Math.min(260, s.height * 0.4));
    await expect(page.locator('.strip .cmd').first()).toBeVisible({ timeout: 20_000 });
    for (const sel of ['.tx input', '.tx button[type=submit]', '.strip .cmd']) {
      // Measured in one step: strips re-render several times a second.
      await expect
        .poll(() => page.evaluate((q) => {
          const r = document.querySelector(q)?.getBoundingClientRect();
          return r && r.width > 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
        }, sel), { message: `${sel} on screen` })
        .toBe(true);
    }
    // The canvas is drawn at the device pixel ratio.
    const dpr = await page.evaluate(() => {
      const c = document.querySelector('canvas')!;
      return c.width / c.getBoundingClientRect().width / devicePixelRatio;
    });
    expect(dpr).toBeCloseTo(1, 1);
    // Phones share one panel between strips and radio, switched by tabs.
    if (await page.locator('.mtabs').isVisible()) {
      await page.locator('[data-tab=radio]').click();
      await expect(page.locator('.log')).toBeVisible();
      await expect(page.locator('.strips')).toBeHidden();
      await page.locator('[data-tab=strips]').click();
      await expect(page.locator('.strips')).toBeVisible();
    } else {
      await expect(page.locator('.log')).toBeVisible();
      await expect(page.locator('.strips')).toBeVisible();
    }
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test('two fingers pinch-zoom the map', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.locator('.level-card').nth(1).click();
  await expect(page.locator('canvas')).toBeVisible();
  const scale = () => page.evaluate(() => (window as any).__atc.renderer.cam.scale as number);
  const before = await scale();
  await page.evaluate(() => {
    const c = document.querySelector('canvas')!;
    const r = c.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const ev = (type: string, id: number, x: number) =>
      c.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: cy, bubbles: true, isPrimary: id === 1 }));
    ev('pointerdown', 1, cx - 20);
    ev('pointerdown', 2, cx + 20);
    for (let i = 1; i <= 10; i++) ev('pointermove', 2, cx + 20 + i * 6);
    ev('pointerup', 2, cx + 80);
    ev('pointerup', 1, cx - 20);
  });
  expect(await scale()).toBeGreaterThan(before * 1.5);
  // A pinch is never a tap: nothing got selected.
  await expect(page.locator('.popup')).toBeHidden();
  await ctx.close();
});

test('the optional 8-bit display style applies, persists and renders the map at low resolution', async ({ page }) => {
  await page.goto('/');
  await page.selectOption('#opt-style', 'pixel');
  await expect(page.locator('html')).toHaveAttribute('data-style', 'pixel');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-style', 'pixel');
  await page.locator('.level-card').nth(1).click();
  await expect(page.locator('canvas')).toBeVisible();
  const ratio = await page.evaluate(() => {
    const c = document.querySelector('canvas')!;
    return c.width / c.getBoundingClientRect().width;
  });
  expect(ratio).toBeCloseTo(0.5, 1);
  await page.locator('[data-act=menu]').click();
  await page.selectOption('#opt-style', 'modern');
  await expect(page.locator('html')).toHaveAttribute('data-style', 'modern');
});
