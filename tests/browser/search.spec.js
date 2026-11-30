import { test, expect, open, idle, type, js } from './fixtures.js';

// Your files: the All list (what the menu's document list used to be) and searching everything typed.

/** A document with the given sheets, then put away so the next one starts fresh. */
async function doc(page, title, sheets, where = 'cabinet') {
  await js(page, (t) => { __platen.doc.title = t; }, title);
  for (let i = 0; i < sheets.length; i++) {
    if (i) { await page.keyboard.press('Control+Enter'); await idle(page); }
    await type(page, sheets[i]);
  }
  const id = await js(page, () => __platen.doc.id);
  if (where) await js(page, (w) => __platen.files.put(__platen.doc.id, w), where);
  await page.waitForFunction((d) => __platen.doc.id !== d, id);
  await idle(page);
  return id;
}
const titles = (page) => page.locator('.flist .fl-title').allTextContents();

test('the search finds a word on any sheet, accents or not, and opens the reader at that sheet', async ({ page }) => {
  await open(page);
  await doc(page, 'Roof repairs', ['Dear Mr Harrow,', 'The invoice for the gutters is enclosed.']);
  await doc(page, 'Shopping', ['eggs, flour, lemons']);
  await type(page, 'Met at the café. The crème brûlée was good.');
  await js(page, () => { __platen.doc.title = 'Notes'; });

  // Ctrl+F: your files, on the search box.
  await page.keyboard.press('Control+f');
  await expect(page.locator('#files')).toBeVisible();
  await expect(page.locator('.files-q')).toBeFocused();
  await page.keyboard.type('invoice');
  await expect(page.locator('.fl-status')).toHaveText('1 document');
  expect(await titles(page)).toEqual(['Roof repairs']);
  await expect(page.locator('.fl-snip')).toContainText('Sheet 2');
  await expect(page.locator('.fl-snip mark')).toHaveText('invoice');
  await page.locator('.fl-open').first().click();
  await expect(page.locator('.rd-count')).toHaveText('Sheet 2 of 2');
  await page.keyboard.press('Escape');

  // Accents don't matter either way, and every word has to be there (the open document counts too).
  await page.locator('.files-q').fill('creme CAFE');
  await expect.poll(() => titles(page)).toEqual(['Notes']);
  await page.locator('.files-q').fill('cafe lemons');
  await expect(page.locator('.fl-status')).toHaveText(/Nothing in your files has/);

  // Esc clears the search first, then closes.
  await page.keyboard.press('Escape');
  await expect(page.locator('.files-q')).toHaveValue('');
  await expect(page.locator('#files')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#files')).toBeHidden();
});

test('a letter typed in your files goes into the search box; a place picked clears it', async ({ page }) => {
  await open(page);
  await doc(page, 'Minutes', ['The committee met on Tuesday.']);
  await js(page, () => __platen.files.open('desk'));
  await page.locator('.fp[data-place=cabinet]').focus();
  await page.keyboard.type('tues');
  await expect(page.locator('.files-q')).toHaveValue('tues');
  await expect.poll(() => titles(page)).toEqual(['Minutes']);
  await page.locator('.fp[data-place=cabinet]').click();
  await expect(page.locator('.files-q')).toHaveValue('');
  await expect(page.locator('.folder-tab')).toContainText(['Minutes']);
});

test('words are kept for searching when a document is put away, and found from its history if not', async ({ page }) => {
  await open(page);
  const id = await doc(page, 'Kept', ['A quiet harbour at dawn.']);
  await expect.poll(() => js(page, (d) => __platen.store.getText(d).then((r) => r?.sheets?.[0]?.t || ''), id)).toContain('harbour');
  // Without the record (an older document), the first search reads it from its history.
  await js(page, async (d) => { await __platen.store.dropText(d); __platen.search.forget(d); }, id);
  await js(page, () => __platen.files.find('harbour'));
  await expect.poll(() => titles(page)).toEqual(['Kept']);
  expect(await js(page, (d) => __platen.store.getText(d).then((r) => !!r), id)).toBe(true);
});

test('a thrown-away sheet can be found in the bin until it’s emptied, and then it’s gone from the search too', async ({ page }) => {
  await open(page);
  await type(page, 'one');
  await page.keyboard.press('Control+Enter');
  await idle(page);
  await type(page, 'Secret PIN');
  const id = await js(page, () => __platen.doc.id);
  await page.keyboard.press('Alt+Backspace');
  await idle(page);
  await js(page, () => __platen.files.find('secret'));
  await expect(page.locator('.fl-snip')).toContainText('A sheet in the bin');
  // Opened from the search, it's that sheet, as the bin shows it.
  await page.locator('.fl-open').first().click();
  await expect(page.locator('.rd-where')).toHaveText('A sheet in the bin');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.locator('.fp[data-place=bin]').click();
  await page.getByRole('button', { name: 'Empty the bin' }).click();
  await page.locator('#dialogs').getByRole('button', { name: 'Empty the bin' }).click();
  await expect.poll(() => js(page, () => __platen.archive.binnedSheets().length)).toBe(0);
  await js(page, () => __platen.files.find('secret'));
  await expect(page.locator('.fl-status')).toHaveText(/Nothing in your files has/);
  // Nothing kept for searching still has it either.
  expect(await js(page, (d) => __platen.store.getText(d).then((r) => JSON.stringify(r || '')), id)).not.toMatch(/PIN|Secret/);
});

test('All lists every document but the bin, newest first, with rename, copy and throw away; the menu points there', async ({ page }) => {
  await open(page);
  await doc(page, 'First', ['one']);
  await doc(page, 'Second', ['two']);
  await doc(page, 'Gone', ['three'], 'bin');
  await type(page, 'four');
  await js(page, () => { __platen.doc.title = 'Open one'; });
  await js(page, () => __platen.files.open('all'));
  await expect.poll(() => titles(page)).toEqual(['Open one', 'Second', 'First']);
  await expect(page.locator('.fl-meta').first()).toContainText('In the machine');

  const second = page.locator('.fl-item').filter({ hasText: 'Second' });
  await second.getByRole('button', { name: 'More for “Second”' }).click();
  await second.getByRole('button', { name: 'Rename' }).click();
  await page.locator('#dialogs input').fill('Second, renamed');
  await page.locator('#dialogs input').press('Enter');
  await expect.poll(() => titles(page)).toContain('Second, renamed');

  const first = page.locator('.fl-item').filter({ hasText: 'First' });
  await first.getByRole('button', { name: 'More for “First”' }).click();
  await first.getByRole('button', { name: 'Throw it away' }).click();
  await expect.poll(() => titles(page)).toEqual(['Open one', 'Second, renamed']);
  await expect(page.locator('.fp[data-place=bin] .fp-count')).toHaveText('2');

  // The menu's Documents page no longer has a list of its own: it sends you here.
  await page.keyboard.press('Escape');
  await js(page, () => __platen.menu.open('documents'));
  await expect(page.locator('.doclist')).toHaveCount(0);
  await page.locator('#drawer').getByText('Your files', { exact: true }).click();
  await expect(page.locator('.fp[data-place=all]')).toHaveAttribute('aria-selected', 'true');
});
