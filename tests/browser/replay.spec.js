import { test, expect, open, idle, type, js, append, paperMarks } from './fixtures.js';

test('replay shows the crumple only from the moment it happened', async ({ page }) => {
  await open(page);
  await type(page, 'Before.');
  await append(page, { k: 'crumple', page: 0, seed: 4 });
  await type(page, ' After.');
  await idle(page);
  await page.keyboard.press('Alt+h');
  await expect(page.locator('#replay')).toBeVisible();
  await js(page, () => __platen.replay.seek(0, true));
  expect(await paperMarks(page)).toEqual([]);
  await js(page, () => __platen.replay.seek(__platen.replay.timeAtIndex(__platen.doc.events.length), true));
  expect(await paperMarks(page)).toEqual(['cm']);
  await page.keyboard.press('Escape');
  await expect(page.locator('#replay')).toBeHidden();
  expect(await paperMarks(page)).toEqual(['cm']);
});
