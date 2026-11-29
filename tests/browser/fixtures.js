// Shared set-up for the browser tests.
//
// - Fonts come from the @fontsource packages instead of Google Fonts, so the tests
//   don't need the network and render the same everywhere.
// - The start card is taken out of the way (as if you'd pressed Return), unless a test
//   asks for it with test.use({ startCard: true }).
// - Any error thrown in the page fails the test.

import { test as base, expect } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FS = fileURLToPath(new URL('../../node_modules/@fontsource/', import.meta.url));
const FONTS = [['special-elite', [400]], ['courier-prime', [400, 700]], ['cutive-mono', [400]], ['ibm-plex-mono', [400]],
  ['ibm-plex-sans', [400, 500, 600]], ['ibm-plex-serif', [400]], ['oswald', [600]], ['caveat', [600]], ['lekton', [400]],
  ['pt-mono', [400]], ['xanh-mono', [400, '400-italic']]];
let css = null;
function fontCss() {
  if (css != null) return css;
  const out = [];
  for (const [pkg, weights] of FONTS) for (const w of weights) for (const sub of ['latin', 'latin-ext']) {
    const f = `${FS}${pkg}/${sub}-${w}.css`;
    if (existsSync(f)) out.push(readFileSync(f, 'utf8').replaceAll('./files/', `https://fonts.gstatic.com/local/${pkg}/files/`));
  }
  css = out.join('\n');
  return css;
}

async function routeFonts(page) {
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: fontCss(), headers: { 'Access-Control-Allow-Origin': '*' } }));
  await page.route('https://fonts.gstatic.com/local/**', (r) => {
    const fp = `${FS}${r.request().url().split('/local/')[1]}`;
    if (!existsSync(fp)) return r.abort();
    return r.fulfill({ status: 200, body: readFileSync(fp), headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': fp.endsWith('2') ? 'font/woff2' : 'font/woff' } });
  });
}

// Takes the start card's first choice the moment it shows, which is what Return does.
const SKIP_START = `(() => {
  const go = () => { const b = document.querySelector('#start .start-choice');
    if (b && document.body.classList.contains('start-open')) { b.click(); return true; } return false; };
  new MutationObserver((_, o) => { if (go()) o.disconnect(); })
    .observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
})();`;

export const test = base.extend({
  startCard: [false, { option: true }],
  page: async ({ page, startCard }, use) => {
    await routeFonts(page);
    if (!startCard) await page.addInitScript(SKIP_START);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await use(page);
    expect(errors, 'errors thrown in the page').toEqual([]);
  },
});
export { expect };

/** Load the app and wait until it's ready to type on. */
export async function open(page, { click = true } = {}) {
  await page.goto('/index.html');
  await page.waitForFunction(() => window.__platen && !window.__platen.loading && window.__platen.doc?.id !== 'loading');
  if (click) {
    const v = page.viewportSize();
    await page.mouse.click(v.width / 2, v.height * 0.55);
  }
}

/** Run an expression in the page (a string of JS, or a function with one argument). */
export const js = (page, expr, arg) => (typeof expr === 'string' ? page.evaluate(expr) : page.evaluate(expr, arg));

/** Until the machine has finished typing (the last type bar has landed) and the sheet has finished drawing. */
export async function idle(page) {
  await page.waitForFunction(() => __platen.machine.isIdle() && !__platen.surface.busy, null, { timeout: 30_000 });
}

/** Type on the machine and wait until every key has landed in the document and been drawn. */
export async function type(page, text, delay = 2) {
  const before = await page.evaluate(() => __platen.doc.events.length);
  // Every key is an event (letters, spaces, returns); shifted capitals add none.
  const keys = [...text].length;
  await page.keyboard.type(text, { delay });
  await page.waitForFunction(([n, k]) => __platen.doc.events.length >= n + k, [before, keys], { timeout: 30_000 });
  await idle(page);
}

/** Append an event to the open document, timed like a keystroke. */
export const append = (page, ev) => page.evaluate((e) => { const a = __platen; a.append({ t: a.docT(), ...e }); }, ev);

/** The open document as text. */
export const text = (page) => page.evaluate(async () => (await import('/js/model.js')).docText(__platen.state));

/** The kinds of paper marks on a sheet of the open document ('cr', 'cm', 'ir', 'ph'). */
export const paperMarks = (page, sheet = 0) => page.evaluate((i) => __platen.state.pages[i].marks.filter((m) => ['cr', 'cm', 'ir', 'ph'].includes(m.k)).map((m) => m.k), sheet);

/** Every letter struck in a stored document's history, joined (spaces are separate events). */
export const storedLetters = (page, id) => page.evaluate(async (d) => {
  const a = __platen;
  const doc = d === a.doc.id ? a.doc : await a.store.loadDoc(d);
  return doc.events.filter((e) => e.k === 'strike').map((e) => e.ch).join('');
}, id);
