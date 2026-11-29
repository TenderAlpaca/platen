// Typing class. Pick an assignment and it goes on a copy holder beside the paper:
// a letter to copy, a rough draft with pen corrections, or a telegram pasted up
// from the tape. A metal line guide follows the line you're on. The clock starts
// with your first key and stops when you type the last word, hand it in, or the
// time limit runs out (the bell rings).
//
// Marking is the old contest way: errors are counted by word (wrong, missing or
// extra), five strokes make a word, and net speed takes ten words off for every
// error. The grade is stamped on the sheet. Assignments go in their own document,
// "Typing class", one sheet each, so your own documents stay as they are.

import { el, clamp } from '../util.js';
import { pageText } from '../model.js';
import { machineById } from '../profiles.js';
import { LETTERS, DRAFTS, TELEGRAMS, parseDraft } from './lesson-texts.js';

const LIMITS = [[0, 'No limit'], [60, '1 min'], [180, '3 min'], [300, '5 min']];
const KINDS = {
  letter: { name: 'Copy a letter', how: 'Type it as it stands.' },
  draft: { name: 'Rough draft', how: 'Type the corrected version: leave out what’s struck through and put in what’s written above.' },
  telegram: { name: 'Telegram', how: 'Type the message off the tape, in capitals.' },
};
const COUNTED = new Set(['strike', 'space', 'return', 'tab', 'back', 'correct', 'fluid', 'erase']);

export const wordsOf = (s) => String(s).split(/\s+/).filter(Boolean);

/** The same word, allowing a typist's old habits: l for 1 and O for 0. Telegrams don't mind case. */
export function same(t, s, caseless) {
  if (caseless) { t = t.toUpperCase(); s = s.toUpperCase(); }
  if (t === s) return true;
  if (t.length !== s.length) return false;
  for (let i = 0; i < t.length; i++) {
    const a = t[i], b = s[i];
    if (a === b || (b === '1' && (a === 'l' || a === 'L')) || (b === '0' && (a === 'O' || a === 'o'))) continue;
    return false;
  }
  return true;
}

/**
 * Marks typed words against the source. Errors are word edits (one per wrong, missing or extra word).
 * Unfinished work is marked up to where it got. Speeds: five strokes a word; net takes ten words off per error.
 */
export function score(typed, source, { caseless = false, finished = true, ms }) {
  // Stopped in the middle of a word: that word isn't counted, for or against.
  if (!finished && typed.length && typed.length <= source.length) {
    const t = typed[typed.length - 1], w = source[typed.length - 1];
    const norm = (x) => (caseless ? x.toUpperCase() : x);
    if (t.length < w.length && norm(w).startsWith(norm(t))) typed = typed.slice(0, -1);
  }
  const n = typed.length, m = source.length;
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = [i];
    for (let j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (same(typed[i - 1], source[j - 1], caseless) ? 0 : 1));
    prev = cur;
  }
  let reached = m;
  if (!finished) {
    // As far as the typing got: the fewest errors, nearest to the number of words typed.
    let best = Infinity;
    for (let j = 0; j <= m; j++) { const c = prev[j] + Math.abs(j - n) * 1e-3; if (c < best) { best = c; reached = j; } }
  }
  const errors = prev[reached];
  const strokes = typed.join(' ').length;
  const min = Math.max(1000, ms) / 60000;
  const words = strokes / 5;
  return {
    typed: n, reached, errors,
    gross: words / min,
    net: Math.max(0, (words - 10 * errors) / min),
    accuracy: Math.max(0, 1 - errors / Math.max(1, reached, n)),
    ms,
  };
}

export function grade(r) {
  if (!r.typed) return null;
  if (r.accuracy >= 0.98 && r.net >= 30) return 'EXCELLENT';
  if (r.accuracy >= 0.95) return 'GOOD';
  if (r.accuracy >= 0.9) return 'FAIR';
  return 'SEE ME';
}

const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const HOLDER_TEXT = [10, 26];
const HOLDER_MIN = { w: 260, h: 220 };

export class Lessons {
  constructor(app) {
    this.app = app;
    this.run = null;
    this.timer = 0;
    this.holder = null;
    this.list = [
      ...LETTERS.map((p) => ({ ...p, kind: 'letter', target: p.text })),
      ...DRAFTS.map((p) => { const d = parseDraft(p.text); return { ...p, kind: 'draft', target: d.target, draft: d.lines }; }),
      ...TELEGRAMS.map((p) => ({ ...p, kind: 'telegram', target: p.text })),
    ];
  }

  get prefs() {
    const p = this.app.prefs;
    if (!p.lessons) p.lessons = { limit: 0, best: {}, doc: null, back: null };
    return p.lessons;
  }

  get running() { return !!this.run && !this.run.done; }

  // ── the picker ──────────────────────────────────────────────────────
  async open() {
    const app = this.app, P = this.prefs;
    let chosen = null;
    const name = `lim-${Math.random().toString(36).slice(2, 6)}`;
    const seg = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Time limit' });
    for (const [v, text] of LIMITS) {
      const id = `${name}-${v}`;
      const input = el('input', { type: 'radio', name, id, value: String(v) });
      input.checked = (P.limit || 0) === v;
      input.addEventListener('change', () => { if (input.checked) { P.limit = v; app.savePrefs(); } });
      seg.append(input, el('label', { for: id, text }));
    }
    const sections = Object.entries(KINDS).map(([kind, K]) => el('section', { class: 'lesson-kind' },
      el('h3', { class: 'sub', text: K.name }),
      el('p', { class: 'ctl-desc', text: K.how }),
      el('div', { class: 'lesson-list' }, this.list.filter((p) => p.kind === kind).map((p) => {
        const best = P.best?.[p.id];
        return el('button', { class: 'lesson-row', type: 'button', onclick: () => { chosen = p; app.dialogs.closeTop(); } },
          el('span', { class: 'lr-title', text: p.title }),
          el('span', { class: 'lr-meta', text: `${wordsOf(p.target).length} words` }),
          el('span', { class: 'lr-best', text: best != null ? `Best ${best} net` : '' }));
      }))));
    const body = el('div', { class: 'lessons' },
      el('p', { class: 'dialog-text', text: 'Pick a piece and copy it onto a fresh sheet. The clock starts with your first key and stops when you type the last word or hand it in. Marked the old contest way: ten words off your speed for every error.' }),
      el('div', { class: 'ctl lesson-limit' }, el('div', { class: 'ctl-label', text: 'Time limit' }), seg),
      ...sections,
      el('p', { class: 'ctl-desc', text: 'Assignments go in their own document, Typing class, one sheet each.' }));
    await app.dialogs.modal({ title: 'Typing assignments', body, wide: true, buttons: [{ label: 'Close', value: null }] });
    if (chosen) await this.start(chosen);
  }

  // ── a run ───────────────────────────────────────────────────────────
  async start(piece) {
    const app = this.app;
    if (app.replay.open) app.replay.close();
    if (app.props.held) app.props.putDown(true);
    this.stop();
    const P = this.prefs;
    const from = app.doc.id === P.doc ? P.back : app.doc.id;
    await this.openClassDoc();
    // A fresh sheet, unless the one in the machine is still blank.
    const S = app.state;
    if (S.pages[S.page]?.marks.some((m) => m.k === 's')) {
      const before = S.page;
      app.shortcut('newSheet');
      for (let i = 0; i < 40 && app.state.page === before; i++) await wait(60);
    }
    P.back = from;
    app.savePrefs();
    this.run = { piece, page: app.state.page, started: 0, doneAt: 0, limit: (P.limit || 0) * 1000, from, done: false,
      source: wordsOf(piece.target), caseless: piece.kind === 'telegram' };
    this.showHolder();
    app.ensureCarriageView(true);
    app.input.focus();
    app.ui.hint(`${KINDS[piece.kind].how} The clock starts with your first key.`, 'lesson', 5200);
    this.app.toolrail?.sync();
  }

  async openClassDoc() {
    const app = this.app, P = this.prefs;
    if (P.doc && app.doc.id === P.doc) return;
    if (P.doc && app.store.index.docs?.[P.doc]) {
      await app.openDocument(P.doc);
      if (app.doc.id === P.doc) return;
    }
    await app.newDocument();
    app.doc.title = 'Typing class';
    P.doc = app.doc.id;
    app.savePrefs();
    await app.saveNow();
    app.topbar?.refresh();
    app.menu?.refresh();
  }

  /** Called with every event appended to the open document. */
  onEvent(ev) {
    const r = this.run;
    if (!r || r.done || !COUNTED.has(ev.k) || this.app.state.page !== r.page) return;
    if (!r.started && (ev.k === 'strike' || ev.k === 'space')) {
      r.started = performance.now();
      clearInterval(this.timer);
      this.timer = setInterval(() => this.tick(), 200);
    }
    this.progress();
  }

  typed() { return wordsOf(pageText(this.app.state.pages[this.run.page])); }

  progress() {
    const r = this.run;
    const typed = this.typed();
    this.guideTo(clamp(typed.length - 1, 0, r.source.length - 1));
    // The last word typed: that's it, handed in (a moment later, in case a full stop is coming).
    clearTimeout(r.fin);
    if (typed.length >= r.source.length && same(typed[typed.length - 1], r.source[r.source.length - 1], r.caseless)) {
      r.fin = setTimeout(() => this.finish('done'), 450);
    }
  }

  elapsed() {
    const r = this.run;
    if (!r || !r.started) return 0;
    return (r.doneAt || performance.now()) - r.started;
  }

  tick() {
    const r = this.run;
    if (!r) return;
    const ms = this.elapsed();
    if (r.limit && ms >= r.limit && !r.done) { this.finish('time'); return; }
    this.renderClock();
  }

  renderClock() {
    const r = this.run;
    if (!r || !this.clockEl) return;
    const ms = this.elapsed();
    this.clockEl.textContent = r.limit ? clock(r.limit - ms) : clock(ms);
    this.clockEl.classList.toggle('low', !!r.limit && r.started && r.limit - ms < 10000);
  }

  /** Done, handed in, or out of time: mark it. */
  async finish(reason) {
    const r = this.run;
    if (!r || r.done) return;
    clearTimeout(r.fin);
    clearInterval(this.timer);
    r.done = true;
    r.doneAt = r.started ? (r.limit ? Math.min(performance.now(), r.started + r.limit) : performance.now()) : 0;
    const app = this.app;
    if (reason === 'time') { app.audio.bell(app.state.m); app.ui.bellGlow?.(); }
    // Let the last keys reach the paper before marking.
    for (let i = 0; i < 20 && app.machine.isBusy(); i++) await wait(50);
    const typed = this.typed();
    const ms = r.started ? r.doneAt - r.started : 0;
    this.hideHolder();
    this.app.toolrail?.sync();
    if (!typed.length || !ms) { this.run = null; app.ui.toast('Nothing typed, so nothing to mark'); return; }
    const res = score(typed, r.source, { caseless: r.caseless, finished: reason === 'done', ms });
    const g = grade(res);
    if (reason === 'time') await wait(500);
    this.stampSheet(g, res);
    const P = this.prefs;
    const net = Math.round(res.net);
    const prevBest = P.best?.[r.piece.id];
    P.best = { ...(P.best || {}), [r.piece.id]: Math.max(prevBest ?? 0, net) };
    P.log = [...(P.log || []), { id: r.piece.id, at: Date.now(), m: app.state.m, gross: Math.round(res.gross), net, errors: res.errors, words: res.typed, ms: Math.round(ms), reason }].slice(-200);
    app.savePrefs();
    await wait(380);
    await this.results(res, g, reason, prevBest);
  }

  /** The teacher's stamp, below the last line, slightly crooked. */
  stampSheet(g, res) {
    const app = this.app, pg = app.state.pages[this.run.page];
    if (!pg || app.state.page !== this.run.page) return;
    let lastY = 0;
    for (const m of pg.marks) if (m.k === 's') lastY = Math.max(lastY, m.y);
    const y = Math.min(pg.h - 48, lastY + 56), x = pg.w - 150;
    app.append({ t: app.docT(), k: 'stamp', st: 'double', lines: [g, `${Math.round(res.net)} WPM NET`], c: 'red',
      x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, a: Math.round((-0.06 + (Math.random() - 0.5) * 0.05) * 1000) / 1000, sz: 0.74, seed: (Math.random() * 4294967296) >>> 0 });
    app.audio.stamp();
  }

  async results(res, g, reason, prevBest) {
    const app = this.app, r = this.run;
    const pct = (v) => `${Math.round(v * 100)} %`;
    const net = Math.round(res.net);
    const row = (label, value, note) => [el('dt', { text: label }), el('dd', {}, el('span', { class: 'lr-v', text: value }), note ? el('span', { class: 'lr-note', text: note }) : null)];
    const lead = reason === 'time' ? `Time! You got ${res.reached} of ${r.source.length} words in.`
      : reason === 'hand' ? `Handed in at ${res.reached} of ${r.source.length} words.`
      : `All ${r.source.length} words, in ${clock(res.ms)}.`;
    const body = el('div', { class: 'lesson-result' },
      el('p', { class: 'lr-grade', text: g }),
      el('p', { class: 'dialog-text', text: `${lead} Typed on the ${machineById(app.state.m).name}.` }),
      el('dl', { class: 'lr-stats' },
        row('Speed', `${Math.round(res.gross)} wpm`, 'five strokes to a word'),
        row('Errors', String(res.errors), res.errors === 1 ? 'a wrong, missing or extra word' : 'wrong, missing or extra words'),
        row('Accuracy', pct(res.accuracy)),
        row('Net speed', `${net} wpm`, 'ten words off for every error, as in the contests'),
        row('Your best here', `${Math.max(prevBest ?? 0, net)} wpm net`, prevBest == null ? 'first try' : net > prevBest ? 'a new best' : '')));
    let backTitle = null;
    if (r.from && r.from !== app.doc.id) backTitle = app.store.index.docs?.[r.from]?.title || 'your document';
    const buttons = [];
    if (backTitle) buttons.push({ label: `Back to ${backTitle}`, value: 'back' });
    buttons.push({ label: 'Another assignment', value: 'another' }, { label: 'Try it again', value: 'again', primary: true });
    const piece = r.piece, from = r.from;
    this.run = null;
    const v = await app.dialogs.modal({ title: 'Marked', body, buttons });
    if (v === 'again') await this.start(piece);
    else if (v === 'another') await this.open();
    else if (v === 'back' && from) await app.openDocument(from);
  }

  /** Stop without marking (closed, or the document changed). */
  stop() {
    if (!this.run) return;
    clearTimeout(this.run.fin);
    clearInterval(this.timer);
    this.run = null;
    this.hideHolder();
    this.app.toolrail?.sync();
  }

  onDoc(id) { if (this.run && id !== this.prefs.doc) this.stop(); }

  // ── the copy holder ─────────────────────────────────────────────────
  showHolder() {
    const r = this.run, p = r.piece;
    if (!this.holder) {
      this.clockEl = el('span', { class: 'holder-clock', 'aria-live': 'off', title: 'The clock' });
      this.titleEl = el('span', { class: 'holder-title' });
      const hand = el('button', { class: 'btn small', type: 'button', onclick: () => this.finish('hand') }, 'Hand in');
      const close = el('button', { class: 'btn icon holder-close', type: 'button', 'aria-label': 'Stop this assignment', title: 'Stop (no mark)', onclick: () => { this.stop(); this.app.input.focus(); } }, '✕');
      this.sheetEl = el('div', { class: 'holder-sheet' });
      this.guideEl = el('div', { class: 'holder-guide', 'aria-hidden': 'true' });
      this.standEl = el('div', { class: 'holder-stand' }, this.sheetEl, this.guideEl);
      this.sizeOut = el('span', { class: 'holder-size-out', 'aria-live': 'polite' });
      const step = (label, d, title) => el('button', { class: 'btn icon holder-step', type: 'button', 'aria-label': title, title, onclick: () => this.setSize(d) }, label);
      this.fitBtn = el('button', { class: 'btn small holder-fit', type: 'button', title: 'Size the text to the holder', onclick: () => this.setSize(null) }, 'Fit');
      const foot = el('div', { class: 'holder-foot' }, el('span', { text: 'Text' }), step('−', -1, 'Smaller text'), this.sizeOut, step('+', 1, 'Larger text'), this.fitBtn,
        el('span', { class: 'holder-grip', 'data-edge': 'br', title: 'Drag to resize' }));
      const edges = ['l', 'r', 'b', 'bl', 'br'].map((e) => el('div', { class: 'holder-edge', 'data-edge': e, 'aria-hidden': 'true' }));
      const bar = el('div', { class: 'holder-bar', title: 'Drag to move. Double-click to put it back.' }, this.titleEl, this.clockEl, hand, close);
      this.holder = el('aside', { id: 'holder', 'aria-label': 'Copy holder' }, bar, this.standEl, foot, ...edges);
      document.querySelector('#ui').append(this.holder);
      this.wireHolder(bar);
      addEventListener('resize', () => { if (this.holder.hidden) return; this.applyGeom(); this.relayout(); });
    }
    this.titleEl.replaceChildren(el('small', { text: KINDS[p.kind].name }), document.createTextNode(p.title));
    this.holder.className = `kind-${p.kind}`;
    const lines = [];
    this.lineOfWord = [];
    const addLine = (node, text) => {
      const li = lines.length;
      lines.push(node);
      for (let i = 0; i < wordsOf(text).length; i++) this.lineOfWord.push(li);
    };
    const sheet = [];
    if (p.kind === 'letter') {
      for (const t of p.target.split('\n')) { const n = el('div', { class: 'hl-line', text: t || ' ' }); addLine(n, t); sheet.push(n); }
    } else if (p.kind === 'draft') {
      for (const parts of p.draft) {
        const n = el('div', { class: 'hl-line' });
        let text = '';
        for (const part of parts) {
          if (part.t != null) { n.append(part.t); text += part.t; continue; }
          text += part.add;
          if (part.old && part.add) n.append(el('span', { class: 'd-rep' }, el('span', { class: 'd-old', text: part.old }), el('span', { class: 'd-add', text: part.add })));
          else if (part.old) n.append(el('span', { class: 'd-old', text: part.old }));
          else n.append(el('span', { class: 'd-ins' }, el('span', { class: 'd-caret', text: '^' }), el('span', { class: 'd-add', text: part.add.trim() })));
        }
        if (!n.childNodes.length) n.textContent = ' ';
        addLine(n, text);
        sheet.push(n);
      }
    } else {
      sheet.push(el('div', { class: 'tg-head' },
        el('div', { class: 'tg-name', text: 'TELEGRAM' }),
        el('div', { class: 'tg-row' }, el('span', { text: `Received at ${p.office}` }), el('span', { text: p.at })),
        el('div', { class: 'tg-row' }, el('span', { class: 'tg-k', text: 'From' }), el('span', { text: p.from })),
        el('div', { class: 'tg-row' }, el('span', { class: 'tg-k', text: 'To' }), el('span', { text: p.to }))));
      // The message comes off the tape in strips, pasted on one under another.
      const strips = [];
      let cur = '';
      for (const w of wordsOf(p.target)) { if (cur && (cur + ' ' + w).length > 30) { strips.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
      if (cur) strips.push(cur);
      const tape = el('div', { class: 'tg-tape' });
      strips.forEach((t, i) => { const n = el('div', { class: 'hl-line tg-strip', text: t }); n.style.setProperty('--tilt', `${((i * 37) % 7 - 3) * 0.18}deg`); addLine(n, t); tape.append(n); });
      sheet.push(tape);
    }
    this.lineEls = lines;
    this.sheetEl.replaceChildren(...sheet);
    this.holder.hidden = false;
    this.applyGeom();
    // Lines stay as they are on the page (see fit).
    this.longest = p.kind === 'telegram' ? 0 : Math.max(...lines.map((n) => (n.textContent || '').replace(/\^/g, '').length));
    this.fit();
    this.clockEl.classList.remove('low');
    this.clockEl.textContent = r.limit ? clock(r.limit) : '0:00';
    this.standEl.scrollTop = 0;
    requestAnimationFrame(() => this.guideTo(0, true));
  }

  hideHolder() { if (this.holder) this.holder.hidden = true; }

  fit() {
    if (!this.holder || this.holder.hidden) return;
    const sheet = this.sheetEl, size = this.holderPrefs.size;
    let px = null, wrap = false;
    if (this.longest) {
      const room = this.standEl.clientWidth - 36;
      // Courier is six-tenths of an em wide; drafts need a little more for the pen above.
      // Lines stay as they are on the page while the type is easy to read. Past that (or when
      // you've asked for bigger text) long lines run on, indented, with a return mark at
      // each real line end.
      const whole = room / (this.longest * 0.6 + 1);
      this.autoPx = Math.min(whole, 15);
      if (size) { px = size; wrap = size > whole + 0.01; } else { wrap = this.autoPx < 12; px = wrap ? 13 : this.autoPx; }
    } else if (size) px = size; // the telegram tape wraps on its own
    sheet.classList.toggle('wrap', wrap);
    sheet.style.fontSize = px ? `${px.toFixed(2)}px` : '';
    this.sizeOut.textContent = String(Math.round(parseFloat(getComputedStyle(sheet).fontSize)));
    this.fitBtn.setAttribute('aria-pressed', String(!size));
  }

  /** Refit and put the guide back under the line it was on. */
  relayout() {
    this.fit();
    if (!this.guideLine) return;
    const li = this.lineEls.indexOf(this.guideLine);
    this.guideTo(li >= 0 ? Math.max(0, this.lineOfWord.indexOf(li)) : 0, true);
  }

  get holderPrefs() {
    const P = this.prefs;
    if (!P.holder || typeof P.holder !== 'object') P.holder = { size: null };
    return P.holder;
  }

  /** A null step goes back to fitting the text to the holder. */
  setSize(d) {
    const H = this.holderPrefs;
    if (d === null) H.size = null;
    else {
      const cur = H.size ?? Math.round(parseFloat(getComputedStyle(this.sheetEl).fontSize));
      H.size = clamp(cur + d, HOLDER_TEXT[0], HOLDER_TEXT[1]);
    }
    this.app.savePrefs();
    this.relayout();
    this.app.input.focus();
  }

  // Phones and desks keep their own place for it: prefs may follow you between them.
  geomKey() { return matchMedia('(max-width: 760px)').matches ? 'narrow' : 'wide'; }

  applyGeom() {
    const g = this.holderPrefs[this.geomKey()];
    if (g) this.placeHolder(g);
    else Object.assign(this.holder.style, { left: '', top: '', width: '', height: '', right: '', bottom: '' });
  }

  placeHolder(g) {
    const vw = innerWidth, vh = innerHeight, M = 6;
    const w = clamp(g.w, Math.min(HOLDER_MIN.w, vw - 2 * M), vw - 2 * M);
    const h = clamp(g.h, Math.min(HOLDER_MIN.h, vh - 2 * M), vh - 2 * M);
    const x = clamp(g.x, M, vw - w - M), y = clamp(g.y, M, vh - h - M);
    this.geom = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
    Object.assign(this.holder.style, { left: `${this.geom.x}px`, top: `${this.geom.y}px`, width: `${this.geom.w}px`, height: `${this.geom.h}px`, right: 'auto', bottom: 'auto' });
  }

  /** The bar moves it; the sides, the bottom and the corner grip resize it. */
  wireHolder(bar) {
    const h = this.holder;
    const start = (e, edge) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const r = h.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, tgt = e.currentTarget;
      tgt.setPointerCapture(e.pointerId);
      h.classList.add(edge ? 'resizing' : 'moving');
      const move = (ev) => {
        const dx = ev.clientX - x0, dy = ev.clientY - y0;
        let x = r.left, y = r.top, w = r.width, hh = r.height;
        if (!edge) { x += dx; y += dy; } else {
          if (edge.includes('l')) { const nw = clamp(w - dx, HOLDER_MIN.w, r.right - 6); x = r.right - nw; w = nw; }
          if (edge.includes('r')) w = Math.max(HOLDER_MIN.w, w + dx);
          if (edge.includes('b')) hh = Math.max(HOLDER_MIN.h, hh + dy);
        }
        this.placeHolder({ x, y, w, h: hh });
        if (edge) this.relayout();
      };
      const up = () => {
        tgt.removeEventListener('pointermove', move); tgt.removeEventListener('pointerup', up); tgt.removeEventListener('pointercancel', up);
        h.classList.remove('moving', 'resizing');
        if (this.geom) { this.holderPrefs[this.geomKey()] = { ...this.geom }; this.app.savePrefs(); }
        this.app.input.focus();
      };
      tgt.addEventListener('pointermove', move); tgt.addEventListener('pointerup', up); tgt.addEventListener('pointercancel', up);
    };
    bar.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) start(e, null); });
    bar.addEventListener('dblclick', (e) => {
      if (e.target.closest('button')) return;
      delete this.holderPrefs[this.geomKey()];
      this.geom = null;
      this.app.savePrefs();
      this.applyGeom();
      this.relayout();
    });
    h.querySelectorAll('[data-edge]').forEach((n) => n.addEventListener('pointerdown', (e) => start(e, n.dataset.edge)));
  }

  /** The line guide sits under the line with this word on it; the sheet scrolls to keep it in view. */
  guideTo(wi, instant) {
    if (!this.holder || this.holder.hidden) return;
    const line = this.lineEls[this.lineOfWord[wi] ?? 0];
    if (!line || line === this.guideLine && !instant) return;
    this.guideLine = line;
    // Centred in the gap between this line and the next, so it hides neither.
    const top = line.offsetTop + line.offsetHeight - 2.5;
    this.guideEl.style.transition = instant ? 'none' : '';
    this.guideEl.style.transform = `translateY(${top}px)`;
    this.lineEls.forEach((n) => n.classList.toggle('current', n === line));
    const st = this.standEl;
    const want = clamp(line.offsetTop - st.clientHeight * 0.3, 0, st.scrollHeight);
    st.scrollTo({ top: want, behavior: instant || this.app.reducedMotion ? 'auto' : 'smooth' });
  }
}
