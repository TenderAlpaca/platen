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

test('the holes stay holes when the sheet is crumpled or folded afterwards', async ({ page }) => {
  await open(page);
  // Notebook paper comes punched; a punch on plain paper makes holes too.
  const alpha = () => js(page, async () => {
    const a = __platen, { PageSurface } = await import('/js/render/page.js');
    const pg = a.state.pages[a.state.page], s = 2;
    const c = await PageSurface.renderFull(a.ink, pg, s, {});
    const ys = pg.w > 600 ? [pg.h / 2 - 306, pg.h / 2, pg.h / 2 + 306] : [pg.h / 2 - 113.4, pg.h / 2 + 113.4];
    return ys.map((y) => c.getContext('2d').getImageData(Math.round(34 * s), Math.round(y * s), 1, 1).data[3]);
  });
  await js(page, () => { const a = __platen; a.append({ t: a.docT(), k: 'sheetNew', paper: 'notebook', size: 'A4' }); });
  await js(page, () => { const a = __platen; a.append({ t: a.docT(), k: 'crumple', page: a.state.page, seed: 12345 }); a.append({ t: a.docT(), k: 'fold', page: a.state.page, n: 3, seed: 777 }); });
  expect(await alpha()).toEqual([0, 0]);
  await js(page, () => { const a = __platen; a.append({ t: a.docT(), k: 'sheetNew', paper: 'bond', size: 'A4' }); a.append({ t: a.docT(), k: 'punch', page: a.state.page }); a.append({ t: a.docT(), k: 'crumple', page: a.state.page, seed: 99 }); });
  expect(await alpha()).toEqual([0, 0]);
});
