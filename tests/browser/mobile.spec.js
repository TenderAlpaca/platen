import { test, expect, open, idle, text, js } from './fixtures.js';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

test('on a phone: tap the paper to type, the tools fold into a handle, your files fit', async ({ page }) => {
  await open(page, { click: false });
  await page.touchscreen.tap(195, 520);
  await page.keyboard.type('Hi', { delay: 20 });
  await idle(page);
  expect((await text(page)).trim()).toBe('Hi');
  const handle = page.locator('.rail-handle');
  await expect(handle).toBeVisible();
  await handle.tap();
  await expect(page.locator('#rail')).toHaveClass(/open/);
  await handle.tap();
  await js(page, () => __platen.files.open('desk'));
  const room = await page.locator('.files-room').boundingBox();
  expect(room.width).toBeLessThanOrEqual(390);
  await page.locator('.md-sheet').tap();
  await expect(page.locator('.rd-page')).toBeVisible();
});
