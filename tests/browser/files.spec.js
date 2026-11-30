import { test, expect, open, idle, type, js } from './fixtures.js';

const place = (page, id) => js(page, (d) => __platen.store.index.docs[d]?.archive?.place || 'desk', id);
/** Holes per sheet of a stored document. */
const holes = (page, id) => js(page, async (d) => {
  const a = __platen, M = await import('/js/model.js');
  const doc = d === a.doc.id ? a.doc : await a.store.loadDoc(d);
  return new M.Derivation(doc).state.pages.map((p) => p.marks.filter((m) => m.k === 'ph').length);
}, id);

async function doc(page, title, sheets) {
  await js(page, (t) => { __platen.doc.title = t; }, title);
  for (let i = 0; i < sheets.length; i++) {
    if (i) { await page.keyboard.press('Control+Enter'); await idle(page); }
    await type(page, sheets[i]);
  }
  return js(page, () => __platen.doc.id);
}

test('Ctrl+O opens your files and Esc closes them', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Control+o');
  await expect(page.locator('#files')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#files')).toBeHidden();
});

test('a filed document gets a folder, reads sheet by sheet, and can lose one sheet', async ({ page }) => {
  await open(page);
  const id = await doc(page, 'Quarterly report', ['First sheet.', 'Second sheet.']);
  await js(page, () => __platen.files.open('desk'));
  await page.getByRole('button', { name: 'File it' }).click();
  await expect.poll(() => place(page, id)).toBe('cabinet');
  await page.locator('.fp[data-place=cabinet]').click();
  await expect(page.locator('.folder-tab')).toContainText(['Quarterly report']);
  await page.locator('.folder').first().click();
  await expect(page.locator('.rd-count')).toHaveText('Sheet 1 of 2');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.rd-count')).toHaveText('Sheet 2 of 2');
  await expect(page.locator('.rd-page pre')).toHaveText(/Second sheet\./);
  await page.getByRole('button', { name: 'Throw sheet 2 away' }).click();
  await expect(page.locator('.rd-count')).toHaveText('1 sheet');
  expect(await place(page, id)).toBe('cabinet');
});

test('a binder punches its sheets, only new ones on the way back, and binds into a book', async ({ page }) => {
  await open(page);
  const id = await doc(page, 'Novel', ['Chapter one.', 'Chapter two.']);
  await js(page, () => __platen.files.open('desk'));
  await page.getByRole('button', { name: 'Put it in a binder' }).click();
  await page.getByRole('button', { name: 'Punch it and put it in' }).click();
  await expect.poll(() => place(page, id)).toBe('shelf');
  expect(await holes(page, id)).toEqual([1, 1]);
  await page.locator('.fp[data-place=shelf]').click();
  await page.locator('.spine.binder').first().click();
  await page.getByRole('button', { name: 'Take it out to type' }).click();
  await expect.poll(() => js(page, () => __platen.doc.id)).toBe(id);
  await page.keyboard.press('Control+Enter');
  await idle(page);
  await type(page, 'Chapter three.');
  await js(page, () => __platen.files.open('desk'));
  await page.getByRole('button', { name: 'Back in its binder' }).click();
  await expect.poll(() => place(page, id)).toBe('shelf');
  expect(await holes(page, id)).toEqual([1, 1, 1]);
  await page.locator('.fp[data-place=shelf]').click();
  await page.locator('.spine.binder').first().click();
  await page.getByRole('button', { name: 'Bind it as a book' }).click();
  await page.getByRole('button', { name: 'Navy' }).click();
  await page.getByRole('button', { name: 'Bind it', exact: true }).click();
  await expect(page.locator('.spine.book')).toHaveCount(1);
  await page.locator('.spine.book').click();
  await expect(page.locator('.rd-count')).toHaveText('Cover');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.rd-count')).toHaveText('Page 1 of 3');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as a booklet PDF' }).click()]);
  expect(download.suggestedFilename()).toMatch(/booklet\.pdf$/);
});

test('sealing a letter folds it in three and puts it in the letter tray, with the PDF if asked', async ({ page }) => {
  await open(page);
  const id = await doc(page, 'Letter to Ann', ['Dear Ann,\n\nThe parcel came today.']);
  await page.locator('#rail [data-tool=envelope]').click();
  await page.locator('.envelope textarea').first().fill('Ann Example\n12 Some Street\nSometown');
  await page.getByLabel('Also save the letter in its envelope as a PDF').check();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.getByRole('button', { name: 'Seal it', exact: true }).click()]);
  expect(download.suggestedFilename()).toMatch(/in an envelope\.pdf$/);
  await expect.poll(() => place(page, id), { timeout: 15_000 }).toBe('tray');
  const folds = await js(page, async (d) => {
    const M = await import('/js/model.js');
    return new M.Derivation(await __platen.store.loadDoc(d)).state.pages[0].marks.filter((m) => m.k === 'cr').map((m) => m.n);
  }, id);
  expect(folds).toEqual([3]);
  await js(page, () => __platen.files.open('tray'));
  await page.locator('.tray-env').first().click();
  await expect(page.getByRole('button', { name: 'Open the envelope' })).toBeVisible();
});

test('while slow storage is at work, a thrown-away document crumples into a ball and its button says so', async ({ page }) => {
  await open(page);
  await type(page, 'A list.');
  await js(page, () => { __platen.doc.title = 'Errands'; });
  await page.keyboard.press('Alt+n');
  await page.waitForFunction(() => __platen.doc.title !== 'Errands');
  // Storage over a slow network: every call takes 600 ms.
  await js(page, () => {
    const a = __platen.store.adapter;
    for (const k of ['getMeta', 'putMeta', 'getChunk', 'putChunk', 'putIndex', 'getText', 'putText']) {
      const f = a[k].bind(a);
      a[k] = async (...x) => { await new Promise((r) => setTimeout(r, 600)); return f(...x); };
    }
  });
  await js(page, () => __platen.files.open('all'));
  const row = page.locator('.fl-item').filter({ hasText: 'Errands' });
  await row.getByRole('button', { name: 'More for “Errands”' }).click();
  const btn = row.getByRole('button', { name: 'Throw it away' });
  await btn.click();
  await expect(row.locator('.crumple-ball')).toBeVisible();
  await expect(row.locator('.btn.busy')).toHaveText(/Throwing it away/);
  await expect(row.locator('.btn.busy')).toBeDisabled();
  // Once it's in the bin: gone from the list, and the bin has it.
  await expect(row).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator('.fp[data-place=bin] .fp-count')).toHaveText('1');
});
