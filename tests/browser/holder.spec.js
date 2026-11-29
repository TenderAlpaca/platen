import { test, expect, open, js } from './fixtures.js';

const box = (page) => page.locator('#holder').boundingBox();
async function startLetter(page) {
  await js(page, () => { void __platen.lessons.open(); });
  await page.getByRole('button', { name: 'Ribbons on order' }).click();
  await expect(page.locator('#holder')).toBeVisible();
}

test('the copy holder moves, resizes and changes its text size, and remembers', async ({ page }) => {
  await open(page);
  await startLetter(page);
  const b0 = await box(page);
  const t = await page.locator('.holder-title').boundingBox();
  await page.mouse.move(t.x + 20, t.y + 8);
  await page.mouse.down();
  await page.mouse.move(t.x - 220, t.y + 48, { steps: 6 });
  await page.mouse.up();
  const b1 = await box(page);
  expect(Math.round(b1.x)).toBe(Math.round(b0.x) - 240);
  expect(Math.round(b1.y)).toBe(Math.round(b0.y) + 40);
  // Wider from the left edge.
  await page.mouse.move(b1.x + 1, b1.y + b1.height / 2);
  await page.mouse.down();
  await page.mouse.move(b1.x - 99, b1.y + b1.height / 2, { steps: 5 });
  await page.mouse.up();
  expect(Math.round((await box(page)).width)).toBe(Math.round(b1.width) + 100);
  const size = () => page.locator('.holder-size-out').innerText();
  const s0 = Number(await size());
  await page.getByRole('button', { name: 'Larger text' }).click();
  await page.getByRole('button', { name: 'Larger text' }).click();
  expect(Number(await size())).toBe(s0 + 2);
  await page.waitForTimeout(800); // prefs are saved a moment later
  const saved = await box(page);
  await page.reload();
  await page.waitForFunction(() => window.__platen && !__platen.loading);
  if (!(await js(page, () => __platen.lessons.running))) await startLetter(page);
  const b2 = await box(page);
  expect(Math.round(b2.x)).toBe(Math.round(saved.x));
  expect(Math.round(b2.width)).toBe(Math.round(saved.width));
  expect(Number(await size())).toBe(s0 + 2);
  // Fit, then a double-click on the bar puts it back.
  await page.getByRole('button', { name: 'Fit' }).click();
  const t2 = await page.locator('.holder-title').boundingBox();
  await page.mouse.dblclick(t2.x + 20, t2.y + 8);
  const b3 = await box(page);
  expect(Math.round(b3.x)).toBe(Math.round(b0.x));
  expect(Math.round(b3.width)).toBe(Math.round(b0.width));
});
