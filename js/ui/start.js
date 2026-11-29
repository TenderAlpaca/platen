// The start screen: a card lying on the desk with the choices typed on it by
// the machine you're using (the notes in the red half of the ribbon), and the
// steel line guide from the copy holder under the one you're on. Number keys,
// arrows and Return, or a click. Esc carries on where you left off.
//
//   Carry on with <your last document>
//   Start a new document
//   Typing class (the assignments)
//   Open another document

import { el, makeCanvas, hash32, clamp } from '../util.js';
import { paintPaper } from '../render/paper.js';
import { docText, countWords, livePages, cpiOf } from '../model.js';
import { MACHINES, machineById, propWidth } from '../profiles.js';

const WIDE = 470;  // the card, in points: room for a 48-letter note at ten to the inch
const LEFT = 40;   // its left margin
const LINE = 13;   // single spacing on the card

function when(ts) {
  if (!ts) return '';
  const d = new Date(ts), now = new Date();
  const hm = d.toTimeString().slice(0, 5);
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((day - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (diff === 0) return `today at ${hm}`;
  if (diff === 1) return `yesterday at ${hm}`;
  return `on ${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'long' })}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ''}`;
}

export class StartScreen {
  constructor(app) {
    this.app = app;
    this.open = false;
    this.sel = 0;
  }

  /** The choices, worked out from the document that's open behind the card. */
  choices() {
    const app = this.app, S = app.state, doc = app.doc;
    const typed = doc.events.some((e) => e.k === 'strike');
    const out = [];
    if (typed) {
      const sheets = livePages(S).length, words = countWords(docText(S));
      const isClass = doc.id === app.lessons?.prefs.doc;
      out.push({ id: 'resume', line: `Carry on with ${doc.title || 'Untitled'}`,
        note: isClass ? `Your typing class. Last typed ${when(doc.updated)}.` : `${sheets} ${sheets === 1 ? 'sheet' : 'sheets'}, ${words} ${words === 1 ? 'word' : 'words'}. Last typed ${when(doc.updated)}.` });
      out.push({ id: 'new', line: 'Start a new document' });
    } else {
      out.push({ id: 'resume', line: 'Start typing', note: 'A clean sheet is in the machine.' });
    }
    out.push({ id: 'class', line: 'Typing class', note: 'Letters, drafts and telegrams against the clock.' });
    if (Object.keys(app.store.index.docs || {}).length > 1) out.push({ id: 'open', line: 'Go to your files', note: 'The desk, the filing cabinet, the shelf, the letter tray and the bin.' });
    return out;
  }

  show() {
    if (this.open) return;
    const app = this.app;
    this.open = true;
    this.items = this.choices();
    this.sel = 0;
    app.hud.clearHint('welcome');
    if (!this.root) this.build();
    this.root.hidden = false;
    this.root.classList.remove('leaving');
    document.body.classList.add('start-open');
    this.render();
    requestAnimationFrame(() => { this.root.classList.add('in'); this.buttons[0]?.focus({ preventScroll: true }); });
  }

  build() {
    const app = this.app;
    this.cv = el('canvas', { class: 'start-card-paper', 'aria-hidden': 'true' });
    this.list = el('div', { class: 'start-choices', role: 'list' });
    this.rule = el('div', { class: 'start-rule', 'aria-hidden': 'true' });
    this.card = el('div', { class: 'start-card' }, this.cv, this.rule, this.list);
    this.machineSel = el('select', { 'aria-label': 'Machine' }, MACHINES.map((m) => el('option', { value: m.id, text: m.name })));
    this.machineSel.addEventListener('change', () => { app.switchMachine(this.machineSel.value); this.render(); this.buttons[this.sel]?.focus({ preventScroll: true }); });
    this.skip = el('input', { type: 'checkbox', id: 'start-skip' });
    this.skip.addEventListener('change', () => { app.prefs.skipStart = this.skip.checked; app.savePrefs(); });
    const foot = el('div', { class: 'start-foot' },
      el('label', { class: 'start-machine' }, el('span', { text: 'Typed on the' }), this.machineSel),
      el('label', { class: 'start-skip', for: 'start-skip' }, this.skip, el('span', { text: 'Next time, open straight to my writing' })));
    this.root = el('div', { id: 'start', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Platen' }, this.card, foot);
    this.root.addEventListener('keydown', (e) => this.onKey(e));
    document.body.append(this.root);
    addEventListener('resize', () => { if (this.open) this.render(); });
  }

  /** Type the card: the title letter-spaced, each choice with its number, notes in red. */
  render() {
    const app = this.app, S = app.state, m = S.m, prof = machineById(m);
    this.machineSel.value = m;
    this.skip.checked = !!app.prefs.skipStart;
    const cpi = cpiOf(S), p = 72 / cpi;
    // On a phone the card is narrower, so its type shows at full size; long notes run onto a
    // second line rather than being cut short.
    const cssW = Math.min(640, innerWidth * 0.92);
    const W = cssW < 420 ? Math.max(300, Math.round(cssW / 1.06)) : WIDE;
    const maxCols = Math.floor((W - LEFT * 2) / p);
    const fit = (t, n) => (t.length > n ? `${t.slice(0, Math.max(1, n - 3)).trimEnd()}...` : t);
    const wrap = (t, n) => {
      const out = [];
      let cur = '';
      for (const w of t.split(' ')) {
        if (cur && (cur + ' ' + w).length > n) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
      }
      if (cur) out.push(cur);
      return out.length > 2 ? [out[0], fit(out.slice(1).join(' '), n)] : out;
    };
    // Lay out the lines in points.
    const rows = [];
    let y = 46;
    const title = 'P L A T E N';
    rows.push({ text: title, x: (W - title.length * p) / 2, y, color: 'black' });
    y += LINE * 2.6;
    const blocks = [];
    this.items.forEach((it, i) => {
      const y0 = y - LINE + 3;
      rows.push({ text: `${i + 1}`, x: LEFT, y, color: 'black' });
      rows.push({ text: fit(it.line, maxCols - 4), x: LEFT + p * 4, y, color: 'black' });
      if (it.note) {
        const red = prof.ink.colors.includes('red') ? 'red' : 'black';
        for (const line of wrap(it.note, maxCols - 4)) {
          y += LINE;
          rows.push({ text: line, x: LEFT + p * 4, y, color: red });
        }
      }
      blocks.push({ y0, y1: y + 5 });
      y += LINE * 2;
    });
    const H = y + 10;
    // Draw at the size the card is shown.
    const k = cssW / W, dpr = Math.min(window.devicePixelRatio || 1, 2), sc = k * dpr;
    const c = this.cv;
    c.width = Math.round(W * sc); c.height = Math.round(H * sc);
    c.style.width = `${W * k}px`; c.style.height = `${H * k}px`;
    const g = c.getContext('2d');
    g.setTransform(sc, 0, 0, sc, 0, 0);
    const pg = { w: W, h: H, seed: hash32(app.doc.seed || 7, 'start'), paper: 'cream', marks: [] };
    paintPaper(g, pg, { x: 0, y: 0, w: W, h: H }, sc, 'cream');
    const imp = S.cfg.imp ?? 0.8;
    for (const r of rows) {
      [...r.text].forEach((ch, i) => {
        if (!ch.trim()) return;
        const mk = { k: 's', i: 0, ch: prof.capsOnly ? ch.toUpperCase() : ch, m, cpi, x: r.x + i * p, y: r.y, rb: r.color, p: 0.95,
          seed: hash32(r.y, i, ch.charCodeAt(0), 'start'), rl: 0.95, imp, d: 0, smear: 0 };
        const pw = propWidth(prof, ch);
        if (pw) mk.w = pw;
        app.ink.drawMark(g, mk, pg, sc, {});
      });
    }
    this.card.style.width = `${W * k}px`;
    this.card.style.height = `${H * k}px`;
    // A real button over each choice, so it can be clicked, tabbed to and read out.
    this.buttons = this.items.map((it, i) => {
      const b = blocks[i];
      const btn = el('button', { class: 'start-choice', type: 'button', role: 'listitem', 'aria-label': `${it.line}${it.note ? `. ${it.note}` : ''}`, title: `${i + 1}` });
      btn.style.top = `${b.y0 * k}px`; btn.style.height = `${(b.y1 - b.y0) * k}px`;
      btn.style.left = `${(LEFT - 12) * k}px`; btn.style.right = `${(LEFT - 12) * k}px`;
      btn.addEventListener('click', () => this.choose(i));
      btn.addEventListener('pointerenter', () => this.select(i));
      btn.addEventListener('focus', () => this.select(i));
      return btn;
    });
    this.list.replaceChildren(...this.buttons);
    this.blocks = blocks.map((b) => ({ y0: b.y0 * k, y1: b.y1 * k }));
    this.select(this.sel, true);
  }

  select(i, instant) {
    this.sel = clamp(i, 0, this.items.length - 1);
    this.buttons.forEach((btn, n) => btn.classList.toggle('sel', n === this.sel));
    const b = this.blocks[this.sel];
    this.rule.style.transition = instant ? 'none' : '';
    this.rule.style.transform = `translateY(${(b.y1 + 2).toFixed(1)}px)`;
  }

  onKey(e) {
    if (!this.open) return;
    const n = this.items.length;
    if (e.target === this.machineSel || e.target === this.skip) {
      if (e.key === 'Escape') { e.preventDefault(); this.choose(0); }
      return;
    }
    let handled = true;
    if (e.key === 'ArrowDown') { this.select((this.sel + 1) % n); this.buttons[this.sel].focus({ preventScroll: true }); }
    else if (e.key === 'ArrowUp') { this.select((this.sel - 1 + n) % n); this.buttons[this.sel].focus({ preventScroll: true }); }
    else if (e.key === 'Enter' || e.key === ' ') this.choose(this.sel);
    else if (e.key === 'Escape') this.choose(0);
    else if (/^[1-9]$/.test(e.key) && Number(e.key) <= n) this.choose(Number(e.key) - 1);
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  /** Take the card off the desk, then do what was chosen. */
  async choose(i) {
    if (!this.open) return;
    const it = this.items[i];
    const app = this.app;
    // Straight to typing: on a touch screen the keyboard has to open now, inside the tap.
    if (it.id === 'resume' || it.id === 'new') app.touchKeys?.open();
    this.open = false;
    app.audio.ensure();
    app.audio.pageOut?.();
    this.root.classList.add('leaving');
    this.root.classList.remove('in');
    document.body.classList.remove('start-open');
    await new Promise((r) => setTimeout(r, app.reducedMotion ? 0 : 340));
    this.root.hidden = true;
    app.input.focus();
    if (it.id === 'new') await app.newDocument();
    else if (it.id === 'class') await app.lessons.open();
    else if (it.id === 'open') app.files.open('desk');
    else if (!app.doc.events.some((e) => e.k === 'strike')) {
      const keyboard = matchMedia('(hover: hover) and (pointer: fine)').matches;
      app.hud.hint(keyboard ? 'Start typing. Esc opens the menu.' : 'Tap the paper, or the keyboard button, to type.', 'welcome', 5000);
    }
  }
}
