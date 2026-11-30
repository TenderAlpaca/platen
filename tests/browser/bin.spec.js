import { test, expect, open, idle, type, js, storedLetters } from './fixtures.js';

async function twoSheets(page, second = 'two') {
  await open(page);
  await type(page, 'one');
  await page.keyboard.press('Control+Enter');
  await idle(page);
  await type(page, second);
}
const binned = (page) => js(page, () => __platen.archive.binnedSheets().length);
const discarded = (page, i) => js(page, (n) => !!__platen.state.discarded[n], i);

test('a sheet thrown away goes in the bin crumpled; Ctrl+Z brings it straight back out', async ({ page }) => {
  await twoSheets(page);
  await page.keyboard.press('Alt+Backspace');
  await idle(page);
  expect(await discarded(page, 1)).toBe(true);
  expect(await js(page, () => __platen.state.pages[1].marks.some((m) => m.k === 'cm'))).toBe(true);
  expect(await binned(page)).toBe(1);
  await page.keyboard.press('Control+z');
  await idle(page);
  expect(await discarded(page, 1)).toBe(false);
  expect(await binned(page)).toBe(0);
});

test('fished out of the bin, a sheet comes back crumpled', async ({ page }) => {
  await twoSheets(page);
  await page.keyboard.press('Alt+Backspace');
  await idle(page);
  await js(page, () => __platen.files.open('bin'));
  await page.locator('.ball').first().click();
  await page.locator('.rd-actions').getByRole('button', { name: 'Fish it out' }).click();
  await expect.poll(() => discarded(page, 1)).toBe(false);
  expect(await js(page, () => __platen.state.pages[1].marks.some((m) => m.k === 'cm'))).toBe(true);
  expect(await binned(page)).toBe(0);
});

test('emptying the bin wipes a thrown-away sheet from the document for good', async ({ page }) => {
  await twoSheets(page, 'Secret PIN');
  const id = await js(page, () => __platen.doc.id);
  await page.keyboard.press('Alt+Backspace');
  await idle(page);
  expect(await storedLetters(page, id)).toContain('PIN');
  await js(page, () => __platen.files.open('bin'));
  await page.getByRole('button', { name: 'Empty the bin' }).click();
  await page.locator('#dialogs').getByRole('button', { name: 'Empty the bin' }).click();
  await expect.poll(() => binned(page)).toBe(0);
  await expect.poll(() => storedLetters(page, id)).not.toContain('PIN');
  await page.reload();
  await page.waitForFunction(() => window.__platen && !__platen.loading);
  const after = await storedLetters(page, id);
  expect(after).not.toMatch(/PIN|Secret/);
  expect(after).toContain('one');
});

test('a whole document thrown away can be fished out, crumpled', async ({ page }) => {
  await open(page);
  await type(page, 'A draft.');
  const id = await js(page, () => __platen.doc.id);
  await js(page, () => __platen.files.open('desk'));
  await page.locator('.md-actions').getByRole('button', { name: 'Throw it away' }).click();
  await expect.poll(() => js(page, (d) => __platen.store.index.docs[d]?.archive?.place, id)).toBe('bin');
  // A fresh sheet goes in the machine once it's gone.
  await expect.poll(() => js(page, (d) => __platen.doc.id !== d, id)).toBe(true);
  await page.locator('.fp[data-place=bin]').click();
  await page.locator('.ball').first().click();
  await page.locator('.rd-actions').getByRole('button', { name: 'Fish it out' }).click();
  await expect.poll(() => js(page, () => __platen.doc.id)).toBe(id);
  expect(await js(page, () => __platen.state.pages[0].marks.some((m) => m.k === 'cm'))).toBe(true);
});
