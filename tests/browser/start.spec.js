import { test, expect, open, idle, type, text, js } from './fixtures.js';

test.use({ startCard: true });
const lines = (page) => js(page, () => __platen.start.items.map((i) => i.line));

test('the first visit opens on the start card; keys don’t type behind it; Return gets you going', async ({ page }) => {
  await open(page, { click: false });
  await expect(page.locator('#start')).toBeVisible();
  expect(await lines(page)).toEqual(['Start typing', 'Typing class']);
  await page.keyboard.type('abc');
  expect((await text(page)).trim()).toBe('');
  await page.keyboard.press('Enter');
  await expect(page.locator('#start')).toBeHidden();
  await type(page, 'Hi');
  expect((await text(page)).trim()).toBe('Hi');
});

test('coming back offers to carry on, and “open straight to my writing” sticks', async ({ page }) => {
  await open(page, { click: false });
  await page.keyboard.press('Enter');
  await type(page, 'Hi');
  await js(page, () => __platen.saveNow());
  await page.reload();
  await expect(page.locator('#start')).toBeVisible();
  expect((await lines(page))[0]).toMatch(/^Carry on with /);
  await page.locator('#start-skip').check();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800); // prefs are saved a moment later
  await page.reload();
  await page.waitForFunction(() => window.__platen && !__platen.loading);
  await page.waitForTimeout(500);
  expect(await js(page, () => __platen.start.open)).toBe(false);
});
