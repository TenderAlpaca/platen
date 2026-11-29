import { test, expect, open, idle, type, text, js } from './fixtures.js';

const hash = (page, i = 0) => js(page, (n) => __platen.surface.constructor.pageHash(__platen.ink, __platen.state.pages[n], 1), i);

test('types what you type, and the sheet comes back identical after a reload', async ({ page }) => {
  await open(page);
  await type(page, 'Hello, world.');
  expect((await text(page)).trim()).toBe('Hello, world.');
  const before = await hash(page);
  await js(page, () => __platen.saveNow());
  await page.reload();
  await page.waitForFunction(() => window.__platen && !__platen.loading);
  await idle(page);
  expect((await text(page)).trim()).toBe('Hello, world.');
  expect(await hash(page)).toBe(before);
});

test('Ctrl+Z takes the last letter back', async ({ page }) => {
  await open(page);
  await type(page, 'abc');
  await page.keyboard.press('Control+z');
  await idle(page);
  expect((await text(page)).trim()).toBe('ab');
});

test('Ctrl+Enter feeds a fresh sheet', async ({ page }) => {
  await open(page);
  await type(page, 'one');
  await page.keyboard.press('Control+Enter');
  await idle(page);
  await type(page, 'two');
  expect(await js(page, () => __platen.state.pages.length)).toBe(2);
  expect((await text(page)).replace(/\s+/g, ' ').trim()).toBe('one two');
});
