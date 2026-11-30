import { test, expect, open, idle, type, js, append } from './fixtures.js';

// The paper remembers: the backing sheet behind the paper (held to the light, or taken out and
// rubbed with the side of a pencil), the ribbon, and burning a sheet, which takes the sheet but not those.

const M = (page, fn, arg) => js(page, async ([f, a]) => { const m = await import('/js/model.js'); return new Function('M', 'S', 'a', `return (${f})(M, S, a)`)(m, __platen.state, a); }, [fn.toString(), arg]);

/** A backing sheet in, then two sheets: a secret on the first, something dull on the second. */
async function twoSheets(page, backing = true) {
  await open(page);
  if (backing) await append(page, { k: 'backingNew', on: true });
  await type(page, 'MEET AT NINE');
  await page.keyboard.press('Control+Enter');
  await idle(page);
  await type(page, 'Dear Ann');
}

test('the backing sheet takes every letter typed in front of it; the ribbon too, blacked out or not', async ({ page }) => {
  await twoSheets(page);
  expect(await M(page, (M, S) => M.backingLetters(S).map((m) => m.ch).join(''))).toBe('MEETATNINEDearAnn');
  // Black out a word on the first sheet: it's still on the ribbon.
  await append(page, { k: 'redact', st: 'marker', r: [70, 60, 140, 80], seed: 1 });
  expect(await M(page, (M, S) => M.ribbonLetters(S).map((m) => m.ch).join(''))).toBe('MEETATNINEDearAnn');
  // A fresh ribbon, and a fresh backing sheet, start empty; with none behind the paper, nothing's kept.
  await js(page, () => __platen.onIntent({ type: 'ribbonNew' }));
  await idle(page);
  expect(await M(page, (M, S) => M.ribbonLetters(S).length)).toBe(0);
  await append(page, { k: 'backingNew', on: false });
  await type(page, 'x');
  expect(await M(page, (M, S) => M.backingLetters(S).length)).toBe(0);
});

test('without a backing sheet there isn’t one: it’s an option, off to begin with', async ({ page }) => {
  await twoSheets(page, false);
  expect(await js(page, () => __platen.state.backingAt)).toBe(null);
  await page.keyboard.press('Alt+u');
  await expect(page.locator('#window [data-v=backing]')).toBeHidden();
  await page.keyboard.press('Escape');
  await js(page, () => __platen.menu.open('paper'));
  await page.locator('#drawer').getByText('A backing sheet behind the paper').click();
  await expect.poll(() => js(page, () => __platen.state.backingAt != null)).toBe(true);
  await expect(page.locator('#drawer').getByRole('button', { name: 'Take it out' })).toBeVisible();
});

test('taken out and shaded with the side of the pencil, the backing sheet shows what was typed in front of it', async ({ page }) => {
  await twoSheets(page);
  const line = await js(page, () => { const m = __platen.state.pages[1].marks.find((k) => k.k === 's'); return { x: m.x, y: m.y }; });
  await js(page, () => __platen.takeOutBacking());
  await idle(page);
  expect(await js(page, () => ({ page: __platen.state.page, held: __platen.props.held, side: __platen.props.side }))).toEqual({ page: 2, held: 'pencil', side: true });
  expect(await M(page, (M, S) => M.dentsOf(S, 2).behind.length)).toBe(17);
  const pts = [];
  for (let y = line.y - 10; y <= line.y + 4; y += 2) for (let x = line.x - 10; x <= line.x + 200; x += 5) pts.push(x, y);
  await append(page, { k: 'draw', tool: 'side', pts });
  const lum = await js(page, async (L) => {
    const a = __platen, { PageSurface } = await import('/js/render/page.js');
    const pg = a.state.pages[a.state.page], s = 3;
    const c = await PageSurface.renderFull(a.ink, pg, s, {});
    const g = c.getContext('2d');
    const mean = (x0, x1) => {
      const d = g.getImageData(Math.round(x0 * s), Math.round((L.y - 7) * s), Math.round((x1 - x0) * s), Math.round(8 * s)).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
      return sum / (d.length / 4) / 3;
    };
    const pitch = 72 / 10;
    return { text: mean(L.x, L.x + pitch * 8), blank: mean(L.x + pitch * 14, L.x + pitch * 24) };
  }, line);
  // Where the letters pressed in, the graphite didn't reach: brighter than plain shading.
  expect(lum.text).toBeGreaterThan(lum.blank + 6);
  // And a fresh backing sheet went in behind.
  expect(await M(page, (M, S) => M.backingLetters(S).length)).toBe(0);
});

test('the lighter burns the sheet on show: gone, not in the bin, but still on the backing sheet', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await append(page, { k: 'backingNew', on: true });
  await type(page, 'Burn after reading');
  await page.locator('#rail [data-tool=lighter]').click();
  const box = await page.locator('#sheet').boundingBox();
  const x = box.x + box.width * 0.3, y = Math.min(box.y + box.height * 0.6, 640);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForFunction(() => __platen.burning, null, { timeout: 5000 });
  await page.mouse.up();
  await page.waitForFunction(() => !__platen.burning && __platen.state.burnt[0], null, { timeout: 20_000 });
  expect(await js(page, () => ({ page: __platen.state.page, binned: __platen.archive.binnedSheets().length, gone: !!__platen.state.discarded[0] })))
    .toEqual({ page: 1, binned: 0, gone: true });
  await expect(page.locator('.toast')).toContainText('burnt');
  expect(await M(page, (M, S) => M.backingLetters(S).map((m) => m.ch).join(''))).toBe('Burnafterreading');
  // Let go too soon, and it doesn't catch.
  await page.locator('#rail [data-tool=lighter]').click();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(1200);
  expect(await js(page, () => Object.keys(__platen.state.burnt).length)).toBe(1);
});

test('at the window: the sheet on the desk or against the light, turned over, the backing sheet and the ribbon', async ({ page }) => {
  await twoSheets(page);
  await page.keyboard.press('Alt+u');
  const win = page.locator('#window');
  await expect(win).toBeVisible();
  await expect(win.locator('.wn-count')).toHaveText('Sheet 2 of 2');
  await win.getByRole('radio', { name: 'Against the window' }).click();
  await expect(win.locator('.wn-note')).toContainText('Against the window');
  await win.getByRole('button', { name: 'Turn it over' }).click();
  await expect(win.locator('.wn-note')).toContainText('From the back');
  await win.getByRole('radio', { name: 'The backing sheet' }).click();
  await expect(win.locator('.wn-note')).toContainText('17 letters pressed into it');
  await expect(win.getByRole('button', { name: 'Take it out to rub it' })).toBeVisible();
  await win.getByRole('radio', { name: 'The ribbon' }).click();
  await expect(win.locator('.wn-note')).toContainText('17 letters since it was fitted');
  await expect(win.locator('.wn-ribbon')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(win).toBeHidden();
  // Typing goes to the paper again.
  await type(page, 'x');
  expect(await js(page, () => __platen.state.pages[1].marks.filter((m) => m.k === 's').length)).toBe(8);
});
test('from your files: hold a filed document up to the light, and burn one for good', async ({ page }) => {
  await open(page);
  await type(page, 'Old minutes');
  const id = await js(page, () => { __platen.doc.title = 'Minutes'; return __platen.doc.id; });
  await js(page, (d) => __platen.files.put(d, 'cabinet'), id);
  await page.waitForFunction((d) => __platen.doc.id !== d, id);
  await js(page, () => __platen.files.open('cabinet'));
  await page.locator('.folder').first().click();
  await page.locator('.rd-actions').getByRole('button', { name: 'Hold it up to the light' }).click();
  await expect(page.locator('#window .wn-title')).toHaveText('Minutes');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.rd-actions').getByRole('button', { name: 'Burn it' }).click();
  await page.locator('#dialogs').getByRole('button', { name: 'Burn it' }).click();
  await expect.poll(() => js(page, (d) => !!__platen.store.index.docs[d], id), { timeout: 20_000 }).toBe(false);
  await expect(page.locator('.toast')).toContainText('is ash');
});
