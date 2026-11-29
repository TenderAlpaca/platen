import { test, expect, open, idle, type, text, js } from './fixtures.js';

/** Where a letter on the sheet is on the screen. */
const at = (page, ch) => js(page, (c) => {
  const a = __platen;
  const m = a.state.pages[0].marks.find((k) => k.k === 's' && k.ch === c);
  const w = m.w || 72 / m.cpi;
  return a.camera.pageToScreen(m.x + w / 2, m.y - 3);
}, ch);
const kinds = (page) => js(page, () => __platen.state.pages[0].marks.map((m) => m.k));

test('the eraser rubs out a letter and correction fluid paints one out', async ({ page }) => {
  await open(page);
  await type(page, 'brown cat');
  await page.locator('#rail [data-tool=eraser]').click();
  let p = await at(page, 'o');
  await page.mouse.click(p.x, p.y);
  await page.locator('#rail [data-tool=fluid]').click();
  p = await at(page, 'c');
  await page.mouse.click(p.x, p.y);
  await idle(page);
  const t = await text(page);
  expect(t).not.toMatch(/[oc]/);
  expect(t).toMatch(/br.wn/);
  expect(t).toMatch(/at/);
});

test('stamps, the marker and the mug leave their marks', async ({ page }) => {
  await open(page);
  await type(page, 'Agent Smith met us');
  await page.locator('#rail [data-tool=stamp]').click();
  await page.getByRole('button', { name: 'TOP SECRET stamp' }).click();
  await page.mouse.click(700, 520);
  await page.keyboard.press('Escape');
  await page.locator('#rail [data-tool=marker]').click();
  const p = await at(page, 'S');
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Escape');
  await page.locator('#rail [data-tool=mug]').click();
  await page.mouse.move(640, 620);
  await page.waitForTimeout(300);
  await page.mouse.click(640, 620);
  await idle(page);
  const k = await kinds(page);
  expect(k).toContain('sp');
  expect(k).toContain('rd');
  expect(k).toContain('st');
  expect(await text(page)).toContain('█');
});
