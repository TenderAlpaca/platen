import { test, expect, open, idle, type, js, text } from './fixtures.js';

// The typewriter drawn around the paper: its keys type, the paper below the platen is out of sight,
// and it steps aside when you look around the page, hold a tool, or switch it off.

const shown = (page) => js(page, () => __platen.machineView.v);
const clip = (page) => js(page, () => document.getElementById('sheet').style.clipPath);

/** Where a key of the drawn keyboard is on screen. */
const keyAt = (page, id) => js(page, (k) => {
  const m = __platen.machineView, key = m.keys.find((x) => x.id === k), f = m.frameInfo;
  return { x: f.ox + (f.bx + key.x) * f.u, y: f.oy + key.y * f.u };
}, id);

test('the machine is drawn under the paper; a click on one of its keys types it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  await js(page, () => { __platen.camera.setZoom(0.7); __platen.onZoom(__platen.camera.k); __platen.moveCamera({ instant: true }); });
  await expect.poll(() => shown(page)).toBe(1);
  // The paper that's gone round the platen is painted over with the desk, never masked (Safari draws
  // a masked, zoomed sheet blurry or not at all).
  expect(await clip(page)).toBe('');
  await type(page, 'Dear ');
  const q = await keyAt(page, 'k:q');
  await page.mouse.click(q.x, q.y);
  const space = await keyAt(page, 'space');
  await page.mouse.click(space.x, space.y);
  const shift = await keyAt(page, 'shift');
  await page.mouse.click(shift.x, shift.y);
  const a = await keyAt(page, 'k:a');
  await page.mouse.click(a.x, a.y);
  await idle(page);
  expect(await text(page)).toBe('Dear q A');
  // Typing on the real keyboard goes on as before.
  await type(page, 'nn');
  expect(await text(page)).toBe('Dear q Ann');
});

test('looking around the page, holding a tool, or switching it off puts the machine away', async ({ page }) => {
  await open(page);
  await expect.poll(() => shown(page)).toBe(1);
  // Look further down the page: the machine steps aside and all of the sheet shows.
  await js(page, () => __platen.camera.lookBy(0, -300));
  await expect.poll(() => shown(page)).toBe(0);
  await js(page, () => __platen.camera.backToCarriage(0));
  await expect.poll(() => shown(page)).toBe(1);
  // A pencil in hand: the whole sheet within reach.
  await js(page, () => __platen.props.pickUp('pencil', 300, 300));
  await expect.poll(() => shown(page)).toBe(0);
  await js(page, () => __platen.props.putDown());
  await expect.poll(() => shown(page)).toBe(1);
  // Off in the menu, and it stays off.
  await js(page, () => __platen.menu.open('look'));
  await page.locator('#drawer').getByText('The typewriter around the paper').click();
  await expect.poll(() => shown(page)).toBe(0);
  expect(await js(page, () => __platen.prefs.look.machine)).toBe(false);
});
