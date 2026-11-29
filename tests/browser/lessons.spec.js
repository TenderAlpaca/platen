import { test, expect, open, js } from './fixtures.js';

test('a telegram handed in early is marked the contest way', async ({ page }) => {
  await open(page);
  await js(page, () => { void __platen.lessons.open(); });
  await page.getByRole('button', { name: 'Storm at the mill' }).click();
  await expect(page.locator('#holder')).toBeVisible();
  await page.keyboard.type('storm damage at the mill stop roof gone', { delay: 15 });
  await page.waitForFunction(() => !__platen.machine.isBusy());
  await page.getByRole('button', { name: 'Hand in' }).click();
  const result = page.locator('.lesson-result');
  await expect(result).toBeVisible({ timeout: 10_000 });
  await expect(result).toContainText('Handed in at');
  await expect(result).toContainText('Net speed');
  await expect(result).toContainText('wpm');
});
