import { test, expect, open, idle, type, text, js, append, paperMarks } from './fixtures.js';

test('folds, crumples, the iron and the punch stay on the sheet, and Ctrl+Z leaves them', async ({ page }) => {
  await open(page);
  await type(page, 'Dear Ann');
  await append(page, { k: 'fold', page: 0, n: 3, seed: 1 });
  await append(page, { k: 'crumple', page: 0, seed: 2 });
  await append(page, { k: 'iron', page: 0 });
  await append(page, { k: 'punch', page: 0, seed: 3 });
  await idle(page);
  expect(await paperMarks(page)).toEqual(['cr', 'cm', 'ir', 'ph']);
  await page.keyboard.press('Control+z');
  await idle(page);
  expect(await paperMarks(page)).toEqual(['cr', 'cm', 'ir', 'ph']);
  expect((await text(page)).trim()).toBe('Dear An');
});

test('the iron on the tool rail flattens a crumpled sheet and leaves a flat one alone', async ({ page }) => {
  await open(page);
  await type(page, 'Crumpled.');
  await append(page, { k: 'crumple', page: 0, seed: 7 });
  await idle(page);
  await page.locator('#rail [data-tool=iron]').click();
  await page.mouse.move(683, 500);
  await page.mouse.click(683, 500);
  await expect.poll(() => paperMarks(page), { timeout: 6000 }).toContain('ir');
  // A fresh, flat sheet: nothing happens, and it says so.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Enter');
  await idle(page);
  // Other hints come and go (a second sheet has its own), so keep a record of every one shown.
  await js(page, () => { const h = __platen.hud, orig = h.hint.bind(h); window.__hints = []; h.hint = (t, ...r) => { window.__hints.push(t); return orig(t, ...r); }; });
  await page.locator('#rail [data-tool=iron]').click();
  await page.mouse.click(683, 500);
  await expect.poll(() => js(page, () => window.__hints.join(' | '))).toContain('Nothing to iron out');
  expect(await paperMarks(page, 1)).toEqual([]);
});
