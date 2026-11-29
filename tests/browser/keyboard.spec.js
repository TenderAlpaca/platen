import { test, expect, open, idle, text, js } from './fixtures.js';

// A phone: its keyboard is emulated by the page shrinking, as Android does when it opens.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const KB = { width: 390, height: 470 }, FULL = { width: 390, height: 844 };
const state = (page) => js(page, () => ({ focused: __platen.touchKeys.focused(), up: __platen.touchKeys.up, want: __platen.touchKeys.want, zoom: __platen.camera.zoom }));

test('a tap opens the keyboard, even with the finger drifting, and after the keyboard was swiped away', async ({ page }) => {
  await open(page, { click: false });
  await js(page, () => __platen.touchKeys.close());
  // A tap with 9 px of drift.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 520 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 206, y: 527 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => (await state(page)).focused).toBe(true);
  // The keyboard comes up...
  await page.setViewportSize(KB);
  await expect.poll(async () => (await state(page)).up).toBe(true);
  // ...and is swiped away (Android's back gesture): the field lets go, so the next tap works again.
  await page.setViewportSize(FULL);
  await expect.poll(async () => (await state(page)).focused).toBe(false);
  // Nothing brings it back uninvited.
  await js(page, () => __platen.input.focus());
  expect((await state(page)).focused).toBe(false);
  await page.locator('#kb-btn').tap();
  expect((await state(page)).focused).toBe(true);
});

test('with the keyboard up the desk makes room and the type comes up to a readable size', async ({ page }) => {
  await open(page, { click: false });
  await page.locator('#kb-btn').tap();
  const z0 = (await state(page)).zoom;
  await page.setViewportSize(KB);
  await expect.poll(async () => (await state(page)).up).toBe(true);
  await expect(page.locator('body')).toHaveClass(/kb-up/);
  await expect(page.locator('#zoombar')).toHaveCSS('opacity', '0');
  expect((await state(page)).zoom).toBeGreaterThan(z0);
  // The typing line sits in the visible part, lower than usual.
  const y = await js(page, () => __platen.camera.strikePoint().y);
  expect(y).toBeGreaterThan(470 * 0.6);
  expect(y).toBeLessThan(470);
  // The hide key on the bar above the keyboard closes it, and everything goes back.
  await page.locator('#kb-bar').getByRole('button', { name: 'Hide the keyboard' }).tap();
  await page.setViewportSize(FULL);
  await expect.poll(async () => (await state(page)).up).toBe(false);
  await expect.poll(async () => (await state(page)).zoom).toBeCloseTo(z0, 3);
});

test('a phone keyboard’s autocorrect doesn’t overstrike what was typed', async ({ page }) => {
  await open(page, { click: false });
  await page.locator('#kb-btn').tap();
  await page.keyboard.insertText('Dear');
  await idle(page);
  // As a phone keyboard sends it: a letter at a time, a typist's pace apart (all at once would
  // jam the machine, as it should).
  await js(page, async () => {
    const t = document.querySelector('#trap');
    const pause = () => new Promise((r) => setTimeout(r, 160));
    const C = (type, data) => t.dispatchEvent(new CompositionEvent(type, { data, bubbles: true }));
    t.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: ' ', bubbles: true, cancelable: true }));
    await pause();
    C('compositionstart', '');
    for (const d of ['t', 'te', 'teh']) { C('compositionupdate', d); await pause(); }
    C('compositionupdate', 'the'); C('compositionend', 'the'); // autocorrect, all at once
    t.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertReplacementText', data: 'Deer', bubbles: true, cancelable: true }));
  });
  await idle(page);
  expect((await text(page)).trim()).toBe('Dear teh');
  expect(await js(page, () => __platen.doc.events.filter((e) => e.k === 'back').length)).toBe(0);
});

test('a tap by the left edge doesn’t pop the sheets open', async ({ page }) => {
  await open(page, { click: false });
  await page.touchscreen.tap(8, 300);
  await page.waitForTimeout(400);
  expect(await js(page, () => __platen.pagestack.visible)).toBe(false);
});
