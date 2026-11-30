import { test, expect, open, idle, text, js } from './fixtures.js';

// A phone: the typewriter keys above the keyboard, and the tools working above the finger.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const KB = { width: 390, height: 470 };
const LIFT = 64;

const focused = (page) => js(page, () => __platen.touchKeys.focused());
const events = (page, k) => js(page, (kind) => __platen.doc.events.filter((e) => e.k === kind).length, k);

/** A finger: down, along, up, as the screen reports it. */
async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  return {
    down: (x, y) => send('touchStart', [{ x, y }]),
    async to(x, y, from, steps = 6) {
      for (let i = 1; i <= steps; i++) await send('touchMove', [{ x: from.x + ((x - from.x) * i) / steps, y: from.y + ((y - from.y) * i) / steps }]);
    },
    up: () => send('touchEnd', []),
  };
}

/** Where a letter on the sheet is on the screen. */
const at = (page, ch, nth = 0) => js(page, ([c, n]) => {
  const a = __platen;
  const m = a.state.pages[0].marks.filter((k) => k.k === 's' && k.ch === c)[n];
  const w = m.w || 72 / m.cpi;
  return a.camera.pageToScreen(m.x + w / 2, m.y - 3);
}, [ch, nth]);

async function typeOnPhone(page, s) {
  await page.locator('#kb-btn').tap();
  await page.keyboard.insertText(s);
  await idle(page);
}

test('the typewriter keys above the keyboard move the carriage, correct and undo, and the keyboard stays up', async ({ page }) => {
  await open(page, { click: false });
  await page.locator('#kb-btn').tap();
  await page.setViewportSize(KB);
  await expect.poll(() => js(page, () => __platen.touchKeys.up)).toBe(true);
  const bar = page.locator('#kb-bar');
  await expect(bar).toBeVisible();
  await expect(page.locator('#kb-btn')).toBeHidden();
  // It sits right on the keyboard and fits the phone.
  const box = await bar.boundingBox();
  expect(box.y + box.height).toBeCloseTo(470, 0);
  expect(await bar.evaluate((b) => b.scrollWidth <= b.clientWidth)).toBe(true);

  await page.keyboard.insertText('Dear sirs');
  await idle(page);
  const key = (name) => bar.getByRole('button', { name, exact: true });
  const S = () => js(page, () => ({ x: __platen.state.x, half: __platen.state.half }));
  const s0 = await S();
  await key('Carriage left').tap();
  expect((await S()).x).toBeLessThan(s0.x);
  await key('Carriage right').tap();
  expect((await S()).x).toBeCloseTo(s0.x, 3);
  await key('Roll the paper on half a line').tap();
  expect((await S()).half).toBe(s0.half + 1);
  await key('Roll the paper back half a line').tap();
  expect((await S()).half).toBe(s0.half);

  await key('White out the last letter').tap();
  await idle(page);
  expect(await events(page, 'correct')).toBe(1);
  expect((await text(page)).trim()).toBe('Dear sir');
  await key('White out the last word').tap();
  await idle(page);
  expect((await text(page)).trim()).toBe('Dear');
  await key('Undo').tap();
  await idle(page);
  expect((await text(page)).trim()).toBe('Dear sir');
  // None of that took the keyboard away.
  expect(await focused(page)).toBe(true);

  // Held, the carriage key repeats.
  const n0 = await events(page, 'moveTo');
  const b = await key('Carriage left').boundingBox();
  const f = await finger(page);
  await f.down(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(1300);
  await f.up();
  expect(await events(page, 'moveTo')).toBeGreaterThanOrEqual(n0 + 3);
  expect(await focused(page)).toBe(true);

  await bar.getByRole('button', { name: 'Hide the keyboard' }).tap();
  expect(await focused(page)).toBe(false);
});

test('with the keyboard down there is still an undo button', async ({ page }) => {
  await open(page, { click: false });
  await typeOnPhone(page, 'Hello');
  await js(page, () => __platen.touchKeys.close());
  await page.locator('#kb-undo').tap();
  await idle(page);
  expect((await text(page)).trim()).toBe('Hell');
});

test('a tool works at a ring above the finger; a quick tap acts right under it', async ({ page }) => {
  await open(page, { click: false });
  await typeOnPhone(page, 'brown cat dog');
  // A carriage return brings the start of the line into view; then closer, to aim at letters.
  await page.keyboard.press('Enter');
  await idle(page);
  await js(page, () => { __platen.touchKeys.close(); __platen.camera.setZoom(1.25); __platen.moveCamera({ instant: true }); });
  await page.waitForTimeout(300);
  for (const ch of 'bg') expect((await at(page, ch)).x).toBeGreaterThan(10), expect((await at(page, ch)).x).toBeLessThan(380);
  const f = await finger(page);

  // Fluid, aimed: the finger lands below and left, slides until the ring is on the r, lets go.
  // (A slow machine mustn't take a pause between events for holding still.)
  await js(page, () => { __platen.props.pickUp('fluid'); __platen.props.holdMs = 60_000; });
  let p = await at(page, 'r');
  const start = { x: p.x - 18, y: p.y + LIFT };
  await f.down(start.x, start.y);
  await f.to(p.x, p.y + LIFT, start, 2);
  // The ring shows where it'll land.
  expect(await js(page, () => __platen.props.paint?.spans?.length)).toBe(1);
  await f.up();
  await idle(page);
  expect(await text(page)).toMatch(/b own/);

  // The marker, a quick tap on a word: that word, under the finger.
  await js(page, () => { __platen.props.pickUp('marker'); __platen.props.holdMs = 320; });
  p = await at(page, 'd');
  await page.touchscreen.tap(p.x, p.y);
  await idle(page);
  expect(await text(page)).not.toMatch(/dog/);
  expect(await text(page)).toMatch(/cat/);

  // Tape: hold still, then drag across "cat" from the ring.
  await js(page, () => __platen.props.pickUp('tape'));
  const c = await at(page, 'c'), t = await at(page, 't');
  await f.down(c.x - 2, c.y + LIFT);
  await page.waitForTimeout(450);
  await f.to(t.x + 2, t.y + LIFT, { x: c.x - 2, y: c.y + LIFT });
  await f.up();
  await idle(page);
  expect(await text(page)).not.toMatch(/cat/);

  // The pen draws at the ring, not under the finger.
  await js(page, () => __platen.props.pickUp('pen'));
  const o = await at(page, 'b');
  const q0 = { x: o.x, y: o.y + 80 };
  await f.down(q0.x, q0.y + LIFT);
  await f.to(q0.x + 60, q0.y + LIFT, { x: q0.x, y: q0.y + LIFT });
  await f.up();
  const off = await js(page, (q) => {
    const a = __platen, d = a.state.pages[0].marks.filter((m) => m.k === 'd').pop();
    const s = a.camera.pageToScreen(d.pts[0], d.pts[1]);
    return Math.hypot(s.x - q.x, s.y - q.y);
  }, q0);
  expect(off).toBeLessThan(4);
});

test('on a touchscreen the loupe changes magnification on a tap, not when you slide it', async ({ page }) => {
  await open(page, { click: false });
  await js(page, () => __platen.props.pickUp('loupe'));
  const f = await finger(page);
  const mag = () => js(page, () => __platen.props.loupe.mag);
  const m0 = await mag();
  await f.down(195, 520);
  await f.to(240, 560, { x: 195, y: 520 });
  await f.up();
  expect(await mag()).toBe(m0);
  // The lens sits above the finger, clear of it.
  const lens = await page.locator('#loupe').boundingBox();
  expect(lens.y + lens.height).toBeLessThan(560);
  await page.touchscreen.tap(240, 560);
  expect(await mag()).toBe((m0 + 1) % 3);
});

test('when the keyboard can’t be measured (inside a frame on iOS), the keys sit under the top bar', async ({ page }) => {
  await open(page, { click: false });
  // The page doesn't shrink: as in an artifact frame on an iPhone, the keyboard is invisible from here.
  await page.locator('#kb-btn').tap();
  const bar = page.locator('#kb-bar');
  await expect(bar).toBeVisible();
  const box = await bar.boundingBox();
  const top = await page.locator('#topbar').boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(top.y + top.height - 2);
  expect(box.y).toBeLessThan(140);
  await page.keyboard.insertText('Dear sir');
  await idle(page);
  await bar.getByRole('button', { name: 'White out the last word', exact: true }).tap();
  await idle(page);
  expect((await text(page)).trim()).toBe('Dear');
  // A keyboard that does show up after all takes the keys back down to it.
  await page.setViewportSize(KB);
  await expect.poll(() => js(page, () => __platen.touchKeys.up)).toBe(true);
  await expect(page.locator('body')).not.toHaveClass(/kb-blind/);
  expect((await bar.boundingBox()).y).toBeGreaterThan(300);
  await bar.getByRole('button', { name: 'Hide the keyboard' }).tap();
  await expect(bar).toBeHidden();
});
