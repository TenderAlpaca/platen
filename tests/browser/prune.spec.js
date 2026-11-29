import { test, expect, open, type, js } from './fixtures.js';

const titles = (page) => js(page, () => __platen.store.listDocs().map((d) => d.title));

test('documents nothing was done in don’t pile up; real ones and renamed ones stay', async ({ page }) => {
  await open(page);
  for (let i = 0; i < 4; i++) await js(page, () => __platen.newDocument());
  expect((await titles(page)).length).toBe(1);
  await page.mouse.click(683, 470);
  await type(page, 'Real work.');
  await js(page, () => __platen.newDocument());
  await js(page, async () => { __platen.doc.title = 'Named but empty'; await __platen.saveNow(); });
  await js(page, () => __platen.newDocument());
  expect(await titles(page)).toHaveLength(3);
  expect(await titles(page)).toContain('Named but empty');
  // Leftovers from before are cleared when the app loads.
  await js(page, async () => {
    const a = __platen;
    for (let i = 0; i < 3; i++) { const d = a.makeDoc(a.doc); d.title = `Untitled — 1 Jan 09:0${i}`; await a.store.saveDoc(d, { pages: 1, words: 0 }); }
  });
  expect(await titles(page)).toHaveLength(6);
  await page.reload();
  await page.waitForFunction(() => window.__platen && !__platen.loading);
  await expect.poll(() => titles(page), { timeout: 6000 }).toHaveLength(3);
});
