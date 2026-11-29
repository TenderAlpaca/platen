// The menu: a right-hand drawer (a bottom sheet on phones). Its front page
// is a short list — one row per topic, each showing its current value —
// and each row opens one page. Expert options sit behind "More" toggles.

import { el, fmtDateTime, fmtDuration, hash32 } from '../util.js';
import { placeOf } from '../features/archive.js';
import { MACHINES, GROUPS, machineById, PAPERS, PAPER_SIZES, PRESET_NAMES, SAMPLE_TEXT, machineCharset, substituteFor, propWidth, capsOf, SPOOLS, DESKS } from '../profiles.js';
import { BACKGROUNDS } from '../audio.js';
import { LIGHT_MODES } from '../render/light.js';
import { paintDesk } from '../render/desk.js';
import { PageSurface } from '../render/page.js';
import { importFile } from '../features/import.js';
import { KEYMAP, SCHEME, MOD, ALT, keyHint, keyOf } from './shortcuts.js';
import { shortcutRows } from './keyshelp.js';

const PAGES = [
  ['machine', 'Machine'], ['paper', 'Paper and ribbon'], ['look', 'Desk and light'], ['realism', 'Realism'], ['sound', 'Sound'],
  ['documents', 'Documents'], ['export', 'Export'], ['keys', 'Keyboard shortcuts'],
];
const TITLES = Object.fromEntries(PAGES);
const PRESET_HELP = {
  authentic: 'Like the real machine: no undo, keys it lacks do nothing, it jams if you type too fast, and the ribbon wears out.',
  comfortable: 'The real feel without the frustration: undo works, no jams, and the ribbon fades slowly.',
  modern: 'Smooth and forgiving: letters appear instantly, a new line starts at the right margin, and the ribbon never fades.',
};
const SPACING = { 1: 'single-spaced', 1.5: '1½-spaced', 2: 'double-spaced' };
const HAS_KEYBOARD = matchMedia('(hover: hover) and (pointer: fine)').matches;

let uidN = 0;
const nid = (p) => `${p}-${++uidN}`;
const chevron = () => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'chev');
  s.innerHTML = '<path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
  return s;
};

const WHERE = {
  cabinet: () => 'In the filing cabinet',
  shelf: (d) => (d.archive?.kind === 'book' ? 'A book on the shelf' : 'In a binder on the shelf'),
  tray: () => 'Sealed in the letter tray',
  bin: () => 'In the bin',
};

export class Menu {
  constructor(app) {
    this.app = app;
    this.drawer = document.querySelector('#drawer');
    this.scrim = document.querySelector('#scrim');
    this.btn = document.querySelector('#menu-btn');
    this.isOpen = false;
    this.page = 'home';
    this.refreshers = [];
    this.samples = new Map();
    this.btn.addEventListener('click', () => this.toggle());
    this.scrim.addEventListener('click', () => this.close());
    this.build();
  }

  toggle() { this.isOpen ? this.close() : this.open(); }

  /** Open the menu, on its front page or straight on one page ('machine', 'documents', …). */
  open(page) {
    this.show(page && TITLES[page] ? page : 'home', !this.isOpen);
    if (this.isOpen) return;
    this.isOpen = true;
    document.body.classList.add('menu-open');
    this.drawer.hidden = false;
    this.scrim.hidden = false;
    this.drawer.setAttribute('aria-hidden', 'false');
    this.btn.setAttribute('aria-expanded', 'true');
    this.refresh();
    requestAnimationFrame(() => this.drawer.classList.add('in'));
    this.statTimer = setInterval(() => this.refreshStats(), 1000);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    clearInterval(this.statTimer);
    document.body.classList.remove('menu-open');
    this.drawer.classList.remove('in');
    this.drawer.setAttribute('aria-hidden', 'true');
    this.btn.setAttribute('aria-expanded', 'false');
    this.scrim.hidden = true;
    setTimeout(() => { if (!this.isOpen) this.drawer.hidden = true; }, 260);
    this.app.input.focus();
  }

  /** Kept for older callers: opens that page. */
  scrollTo(id) { this.open(id); }

  show(page, opening = false) {
    this.page = page;
    for (const [id, node] of this.pageEls) node.hidden = id !== page;
    const home = page === 'home';
    this.backBtn.hidden = home;
    this.brand.hidden = !home;
    this.pageTitle.hidden = home;
    this.pageTitle.textContent = home ? '' : TITLES[page];
    this.body.scrollTop = 0;
    if (page === 'machine') this.renderSamples();
    if (page === 'documents') this.renderDocs();
    if (page === 'look') requestAnimationFrame(() => this.refresh());
    this.refresh();
    if (!opening) requestAnimationFrame(() => (home ? this.homeFirst : this.pageTitle)?.focus({ preventScroll: true }));
    else requestAnimationFrame(() => (home ? this.closeBtn : this.pageTitle).focus({ preventScroll: true }));
  }

  // ── builders ────────────────────────────────────────────────────────
  seg(label, options, get, set, { describe } = {}) {
    const name = nid('seg');
    const wrap = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
    const inputs = options.map(([value, text]) => {
      const id = nid('o');
      const input = el('input', { type: 'radio', name, id, value: String(value) });
      input.addEventListener('change', () => { if (input.checked) set(value); });
      wrap.append(input, el('label', { for: id, text }));
      return input;
    });
    this.refreshers.push(() => {
      const v = get();
      inputs.forEach((i, n) => { i.checked = String(options[n][0]) === String(v); i.disabled = !!options[n][2]?.(); });
    });
    return el('div', { class: 'ctl' }, el('div', { class: 'ctl-label', text: label }), wrap, describe ? el('div', { class: 'ctl-desc', text: describe }) : null);
  }

  switchCtl(label, get, set, desc) {
    const id = nid('t');
    const input = el('input', { type: 'checkbox', id, role: 'switch' });
    input.addEventListener('change', () => set(input.checked));
    this.refreshers.push(() => { input.checked = !!get(); });
    return el('label', { class: 'switch', for: id }, input, el('span', { class: 'sw', 'aria-hidden': 'true' }),
      el('span', { class: 'sw-text' }, el('span', { text: label }), desc ? el('small', { text: desc }) : null));
  }

  slider(label, min, max, step, get, set, fmt = (v) => String(v)) {
    const id = nid('r');
    const out = el('output', { for: id });
    const input = el('input', { type: 'range', id, min: String(min), max: String(max), step: String(step) });
    input.addEventListener('input', () => { out.textContent = fmt(Number(input.value)); set(Number(input.value), false); });
    input.addEventListener('change', () => set(Number(input.value), true));
    this.refreshers.push(() => { const v = get(); input.value = String(v); out.textContent = fmt(v); });
    return el('div', { class: 'ctl slider' }, el('label', { for: id, class: 'ctl-label', text: label }), input, out);
  }

  number(label, min, max, step, get, set, unit = '') {
    const id = nid('n');
    const input = el('input', { type: 'number', id, min: String(min), max: String(max), step: String(step), inputmode: 'decimal' });
    input.addEventListener('change', () => {
      const v = Math.min(max, Math.max(min, Number(input.value) || min));
      input.value = String(v);
      set(v);
    });
    this.refreshers.push(() => { if (document.activeElement !== input) input.value = String(get()); });
    return el('label', { class: 'numfield', for: id }, el('span', { text: label }), el('span', { class: 'numwrap' }, input, unit ? el('em', { text: unit }) : null));
  }

  button(label, onclick, cls = '') { return el('button', { class: `btn ${cls}`, type: 'button', onclick }, label); }

  /** A collapsed group of extra options. */
  more(summary, ...children) {
    return el('details', { class: 'more' }, el('summary', {}, el('span', { text: summary }), chevron()), el('div', { class: 'more-body' }, ...children));
  }

  /** A full-width action row: a label, a short description, an optional key hint. */
  action(label, desc, onclick, key) {
    return el('button', { class: 'arow', type: 'button', onclick },
      el('span', { class: 'arow-text' }, el('span', { class: 'arow-label', text: label }), desc ? el('span', { class: 'arow-desc', text: desc }) : null),
      key && HAS_KEYBOARD ? el('kbd', { text: key }) : null);
  }

  makePage(id, ...children) {
    const node = el('section', { class: 'mpage', id: `page-${id}`, 'aria-label': TITLES[id] || 'Menu', hidden: true }, ...children);
    this.pageEls.set(id, node);
    return node;
  }

  build() {
    const app = this.app;
    this.pageEls = new Map();
    this.backBtn = el('button', { class: 'btn icon back', type: 'button', 'aria-label': 'Back to the menu', onclick: () => this.show('home') });
    this.backBtn.append(chevron());
    this.brand = el('span', { class: 'wordmark', text: 'Platen' });
    this.pageTitle = el('h2', { class: 'page-title', tabindex: '-1' });
    this.closeBtn = el('button', { class: 'btn icon drawer-close', type: 'button', 'aria-label': 'Close menu (Esc)', onclick: () => this.close() }, '✕');
    const head = el('div', { class: 'drawer-head' }, this.backBtn, this.brand, this.pageTitle, this.closeBtn);
    this.body = el('div', { class: 'drawer-body' },
      this.buildHome(), this.buildMachine(), this.buildPaper(), this.buildLook(), this.buildRealism(), this.buildSound(),
      this.buildDocuments(), this.buildExport(), this.buildKeys());
    this.drawer.append(head, this.body);
    this.show('home', true);
  }

  // ── front page ──────────────────────────────────────────────────────
  buildHome() {
    const app = this.app;
    const S = () => app.state;
    const s = () => app.doc.settings;
    const values = {
      machine: () => machineById(S().m).name,
      paper: () => `${PAPERS[s().paper]?.name || 'Bond'}, ${s().paperSize === 'Letter' ? 'US Letter' : 'A4'}, ${SPACING[s().lineSpacing] || 'single-spaced'}${s().carbon ? ', with carbon' : ''}`,
      look: () => `${DESKS[app.deskId()]?.name || 'Walnut'}, ${app.lighting.label().toLowerCase()}${app.prefs.look.props ? ', mug and pens' : ''}`,
      realism: () => PRESET_NAMES[s().preset] + (app.presetIsCustom() ? ', adjusted' : ''),
      sound: () => (app.audio.mix.muted ? 'Muted' : `Volume ${Math.round(app.audio.mix.master * 100)} %`
        + (app.audio.mix.bg && app.audio.mix.bg !== 'none' ? `, ${BACKGROUNDS.find(([id]) => id === app.audio.mix.bg)?.[1].toLowerCase()} in the background` : '')),
      documents: () => app.doc.title || 'Untitled',
      export: () => 'PDF, image, text or backup',
      keys: () => (app.keysHelp.visible ? 'Card is on the desk' : ''),
    };
    const rows = PAGES.filter(([id]) => id !== 'keys' || HAS_KEYBOARD).map(([id, title]) => {
      const val = el('span', { class: 'nav-value' });
      this.refreshers.push(() => { val.textContent = values[id](); });
      return el('button', { class: 'navrow', type: 'button', onclick: () => this.show(id) },
        el('span', { class: 'nav-text' }, el('span', { class: 'nav-title', text: title }), val), chevron());
    });
    this.homeFirst = rows[0];
    this.status = el('p', { class: 'home-status', 'aria-live': 'polite' });
    app.store.onStatus((st) => this.renderStatus(st));
    return this.makePage('home', el('nav', { class: 'navlist', 'aria-label': 'Menu' }, rows), this.status);
  }

  renderStatus(s) {
    const where = this.app.store.backend === 'db' ? 'to your account' : 'in this browser';
    const t = s.state === 'saved' ? `Your work is saved ${where}.` : s.state === 'saving' ? 'Saving…'
      : s.state === 'unavailable' ? 'Your work isn’t being saved here. Use Export to keep a copy.' : s.state === 'error' ? s.msg : '';
    this.status.textContent = t;
    this.status.dataset.state = s.state;
  }

  // ── machine ─────────────────────────────────────────────────────────
  buildMachine() {
    const app = this.app;
    const cur = () => machineById(app.state.m);
    // Controls that only one machine has; moved under whichever row is selected.
    const pitch = this.seg('Letter size', [[10, 'Large (10 per inch)'], [12, 'Small (12 per inch)']],
      () => app.state.pitch.selectric || 10, (v) => app.setPitch('selectric', v));
    const pitchWrap = el('div', {}, pitch);
    const shuttle = this.seg(`Type shuttle${HAS_KEYBOARD ? `  (${ALT}+I)` : ''}`, [[0, 'Upright'], [1, 'Italic']], () => app.state.face || 0,
      (v) => { if (v !== (app.state.face || 0)) app.onIntent({ type: 'shuttle' }); });
    const shuttleWrap = el('div', {}, shuttle);
    const mem = this.switchCtl('Line memory', () => app.lcd.on, (v) => { if (v !== app.lcd.on) app.lcd.toggle(); },
      'Type into the display and fix mistakes there; Return prints the line');
    const memWrap = el('div', {}, mem);
    const blind = this.switchCtl('Hide the line under the roller', () => app.toggles.blind !== false, (v) => app.setToggle('blind', v),
      'You see what you typed once you roll the paper up, as on the real machine');
    const blindWrap = el('div', {}, blind);
    this.coverage = el('p', { class: 'ctl-desc' });
    this.machineExtras = el('div', { class: 'mextras' }, pitchWrap, shuttleWrap, memWrap, blindWrap, this.coverage);
    this.refreshers.push(() => {
      const p = cur();
      pitchWrap.hidden = !p.switchablePitch;
      shuttleWrap.hidden = !p.faces;
      memWrap.hidden = !p.mechanics.lineMemory;
      blindWrap.hidden = !p.mechanics.blindPt;
    });

    this.rows = MACHINES.map((m, i) => {
      const canvas = el('canvas', { class: 'sample', 'aria-hidden': 'true', width: '1', height: '1' });
      this.samples.set(m.id, { canvas, done: false });
      const detail = el('div', { class: 'mdetail', hidden: true }, el('p', { text: m.blurb }));
      const row = el('button', { class: 'mrow', type: 'button', 'aria-pressed': 'false', onclick: () => app.switchMachine(m.id) },
        el('span', { class: 'mrow-text' },
          el('span', { class: 'mname', text: m.name }),
          el('span', { class: 'mera', text: m.era.replace(' · ', ', ') })),
        canvas,
        i < 10 && HAS_KEYBOARD ? el('kbd', { class: 'mkey', text: `${ALT} ${(i + 1) % 10}`, title: `${ALT}+${(i + 1) % 10}` }) : null);
      // The row and its description are one block, so the selected machine reads as a single card.
      const item = el('div', { class: 'mitem' }, row, detail);
      return { id: m.id, group: m.group, row, detail, item };
    });
    this.refreshers.push(() => this.rows.forEach(({ id, row, detail, item }) => {
      const on = app.state.m === id;
      row.setAttribute('aria-pressed', String(on));
      item.classList.toggle('on', on);
      detail.hidden = !on;
      if (on && this.machineExtras.parentElement !== detail) detail.append(this.machineExtras);
    }));
    const groups = GROUPS.map(([g, title]) => el('div', { class: 'mgroup', role: 'group', 'aria-label': title },
      el('h3', { class: 'mgroup-title', text: title }),
      ...this.rows.filter((r) => r.group === g).map((r) => r.item)));
    return this.makePage('machine',
      el('p', { class: 'intro', text: `Pick a typewriter. You can switch any time, even in the middle of a line.${HAS_KEYBOARD ? ` ${ALT}+[ and ${ALT}+] step through them.` : ''}` }),
      ...groups);
  }

  /** Each row shows a sample typed with that machine's own type and ink. */
  async renderSamples() {
    const app = this.app;
    await app.fontsReady;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const m of MACHINES) {
      const s = this.samples.get(m.id);
      if (s.done && s.gen === app.ink.generation) continue;
      const cpi = m.pitchCpi, pitch = 72 / cpi;
      const cols = Math.max(...SAMPLE_TEXT.map((l) => [...l].length));
      const w = cols * pitch + 12, h = SAMPLE_TEXT.length * 13 + 9;
      const pg = { paper: 'bond', seed: hash32('sample', m.id), w, h, marks: [] };
      let maxX = 0;
      SAMPLE_TEXT.forEach((line, li) => {
        let x = 6;
        // The Royal Classic's line spacing slips: show it on the last line.
        const y = 13 + li * 13 - (m.mechanics.lineSlip && li === SAMPLE_TEXT.length - 1 ? 5 : 0);
        [...line].forEach((c0, ci) => {
          const adv = propWidth(m, c0 === ' ' ? ' ' : c0) || pitch;
          if (c0 === ' ') { x += m.proportional ? (m.proportional.space * 72) / m.proportional.upi : pitch; return; }
          // A machine without the key prints what its typist would use (no 1 → lowercase l).
          const c1 = capsOf(m, c0);
          const sub = machineCharset(m).has(c1) ? [c1] : substituteFor(m, c1);
          const ch = sub.length === 1 ? sub[0] : c1;
          const seed = hash32(m.id, li, ci);
          const mk = { k: 's', i: pg.marks.length, ch, m: m.id, cpi, x, y, rb: 'black', p: 0.92, seed, rl: 1, imp: 0.9, d: 0, smear: 0 };
          const wpt = propWidth(m, ch);
          if (wpt) mk.w = wpt;
          if (m.faces && li === 1) mk.f = 1; // the Hammond shows off its italic shuttle
          if (m.mechanics.rush && li === 0 && ci > 3 && ci < 14) { const r = hash32(seed, 'r') / 4294967296; mk.ox = (r - 0.5) * 1.6; mk.oy = ((hash32(seed, 'y') / 4294967296) - 0.5) * 1.4; }
          if (m.mechanics.shiftSlip && ch === 'T' && li === 0) mk.hs = 1;
          pg.marks.push(mk);
          x += wpt || adv;
          maxX = Math.max(maxX, x);
        });
      });
      pg.w = Math.max(pg.w, maxX + 6);
      const cssW = 118;
      const scale = (cssW / pg.w) * dpr;
      const c = await PageSurface.renderFull(app.ink, pg, scale, { sync: true });
      s.canvas.width = c.width; s.canvas.height = c.height;
      s.canvas.style.width = `${c.width / dpr}px`;
      s.canvas.style.height = `${c.height / dpr}px`;
      s.canvas.getContext('2d').drawImage(c, 0, 0);
      s.done = true; s.gen = app.ink.generation;
    }
    const rep = app.ink.coverageReport(machineById(app.state.m));
    this.coverage.textContent = rep.missing.length
      ? `Its typeface has no ${rep.missing.join(' ')}, so those are typed as a letter with an accent struck over it.`
      : '';
    this.coverage.hidden = !rep.missing.length;
  }

  // ── paper and ribbon ───────────────────────────────────────────────
  buildPaper() {
    const app = this.app;
    const s = () => app.doc.settings;
    const types = this.seg('Paper', Object.values(PAPERS).map((p) => [p.id, p.name]), () => s().paper, (v) => app.setSetting({ paper: v }),
      { describe: 'Used for the next sheet you feed in. Sheets you’ve already typed on keep their paper.' });
    const sizes = this.seg('Size', Object.entries(PAPER_SIZES).map(([k]) => [k, k === 'A4' ? 'A4' : 'US Letter']), () => s().paperSize, (v) => app.setSetting({ paperSize: v }));
    const spacing = this.seg('Line spacing', [[1, 'Single'], [1.5, '1½'], [2, 'Double']], () => s().lineSpacing, (v) => app.setLayout({ lineSpacing: v }));
    const carbon = this.switchCtl('Carbon copy', () => s().carbon, (v) => app.setSetting({ carbon: v }), 'Keeps a second copy of every sheet, typed through carbon paper');
    const ccol = this.seg('Carbon colour', [['carbonBlue', 'Blue-black'], ['carbonPurple', 'Purple']], () => s().carbonColor, (v) => app.setSetting({ carbonColor: v }));
    const ccolWrap = el('div', {}, ccol);
    this.refreshers.push(() => { ccolWrap.hidden = !s().carbon; });

    const spoolOf = () => app.state.spool?.[app.state.m] || 'black';
    const color = this.seg('Ribbon colour', SPOOLS, spoolOf, (v) => { if (v !== spoolOf()) app.onIntent({ type: 'ribbonNew', c: v }); },
      { describe: 'Picking a colour fits a fresh ribbon in it.' });
    const half = this.switchCtl('Print with the red half', () => app.state.ribbon === 'red',
      (v) => { if (v !== (app.state.ribbon === 'red')) app.onIntent({ type: 'ribbonToggle' }); },
      HAS_KEYBOARD ? `This machine takes a two-colour ribbon. ${ALT}+R switches while you type.` : 'This machine takes a two-colour ribbon.');
    const halfWrap = el('div', {}, half);
    this.refreshers.push(() => { halfWrap.hidden = !machineById(app.state.m).ink.colors.includes('red'); });
    const meter = el('div', { class: 'meter', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': 'Ink left in the ribbon' }, el('i'));
    const lvl = el('span', { class: 'ctl-desc' });
    this.refreshers.push(() => {
      const v = Math.round((app.state.ink[app.state.m] ?? 1) * 100);
      meter.setAttribute('aria-valuenow', String(v));
      meter.firstChild.style.width = `${v}%`;
      lvl.textContent = v >= 99 ? 'Fresh ribbon.' : `${v} % left. Print gets fainter as it wears; a new ribbon makes it dark again.`;
    });

    const margins = el('div', { class: 'numgrid' },
      this.number('Left', 5, 60, 1, () => s().margins.l, (v) => app.setMargins({ l: v }), 'mm'),
      this.number('Right', 5, 60, 1, () => s().margins.r, (v) => app.setMargins({ r: v }), 'mm'),
      this.number('Top', 5, 60, 1, () => s().margins.t, (v) => app.setMargins({ t: v }), 'mm'),
      this.number('Bottom', 5, 60, 1, () => s().margins.b, (v) => app.setMargins({ b: v }), 'mm'));
    const tabEvery = this.number('A tab stop every', 2, 20, 1, () => (s().tabs[1] - s().tabs[0]) || 5, (v) => app.setLayout({ tabs: Array.from({ length: 30 }, (_, i) => (i + 1) * v) }), 'spaces');
    const tabList = el('input', { type: 'text', class: 'tabslist', 'aria-label': 'Tab stops, in spaces from the left margin', placeholder: 'For example 5, 12, 30' });
    tabList.addEventListener('change', () => {
      const v = tabList.value.split(/[\s,;]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0 && n < 120);
      if (v.length) app.setLayout({ tabs: [...new Set(v)].sort((a, b) => a - b) });
    });
    this.refreshers.push(() => { if (document.activeElement !== tabList) tabList.value = s().tabs.slice(0, 12).join(', '); });

    return this.makePage('paper',
      types, sizes, spacing,
      el('div', { class: 'stack' },
        this.action('Feed a new sheet', 'Starts a fresh page', () => { this.close(); app.shortcut('newSheet'); }, keyOf('newSheet')),
        this.action('Throw this sheet away', 'You can bring it back from the message that appears', () => { this.close(); app.trashSheet(app.state.page); }, keyOf('trash'))),
      el('h3', { class: 'sub', text: 'Ribbon' }),
      color, halfWrap,
      el('div', { class: 'ctl' }, el('div', { class: 'ctl-label', text: 'Ink left' }), meter, lvl),
      el('div', { class: 'btnrow' }, this.button('Fit a new ribbon', () => app.onIntent({ type: 'ribbonNew' }))),
      this.more('Carbon copy, margins and tabs',
        carbon, ccolWrap,
        el('div', { class: 'ctl' }, el('div', { class: 'ctl-label', text: 'Margins' }), margins),
        el('div', { class: 'ctl' }, el('div', { class: 'ctl-label', text: 'Tab stops' }), tabEvery,
          el('label', { class: 'field' }, el('span', { class: 'ctl-desc', text: 'Or list your own, in spaces from the left margin' }), tabList))));
  }

  // ── desk and light ──────────────────────────────────────────────────
  buildLook() {
    const app = this.app;
    const look = () => app.prefs.look;
    const light = () => look().light;
    // Desk: a swatch for each surface, plus the machine's own.
    const name = nid('desk');
    const swatches = [['auto', 'The machine’s own'], ...Object.entries(DESKS).map(([id, d]) => [id, d.name])].map(([id, label]) => {
      const iid = nid('d');
      const input = el('input', { type: 'radio', name, id: iid, value: id });
      input.addEventListener('change', () => { if (input.checked) app.setLook({ desk: id }); });
      const cv = el('canvas', { 'aria-hidden': 'true' });
      let painted = '';
      this.refreshers.push(() => {
        input.checked = (look().desk || 'auto') === id;
        const want = `${id === 'auto' ? machineById(app.state.m).theme.desk : id}|${document.body.classList.contains('dark')}`;
        if (want !== painted && this.isOpen && this.page === 'look') { paintDesk(cv, want.split('|')[0], want.endsWith('true'), { w: 104, h: 58, scale: 0.32 }); painted = want; }
      });
      return el('div', { class: 'swatch' }, input, el('label', { for: iid }, cv, el('span', { text: label })));
    });
    const desks = el('div', { class: 'ctl' }, el('div', { class: 'ctl-label', text: 'Desk' }), el('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Desk' }, swatches));

    const mode = this.seg('Light', LIGHT_MODES, () => light().mode, (v) => app.setLook({ light: { mode: v } }),
      { describe: '' });
    const modeDesc = mode.querySelector('.ctl-desc') || el('div', { class: 'ctl-desc' });
    if (!modeDesc.parentNode) mode.append(modeDesc);
    const MODE_HELP = {
      lamp: 'A pool of light around the typing line.',
      window: 'Daylight from one side, with the shadow of the window frame.',
      candle: 'Warm, dim and flickering.',
      clock: 'Morning sun, daylight, late afternoon, then the lamp at night — from your clock.',
    };
    this.refreshers.push(() => { modeDesc.textContent = MODE_HELP[light().mode] || ''; });
    const bright = this.slider('Brightness', 0.4, 1.4, 0.05, () => light().bright ?? 1,
      (v, commit) => { app.lighting.set({ ...light(), bright: v }); if (commit) app.setLook({ light: { bright: v } }); }, (v) => `${Math.round(v * 100)} %`);
    const sideLamp = this.seg('Lamp position', [['left', 'Left'], ['center', 'Above'], ['right', 'Right']], () => light().side || 'center', (v) => app.setLook({ light: { side: v } }));
    const sideWin = this.seg('Window on the', [['left', 'Left'], ['right', 'Right']], () => (light().side === 'right' ? 'right' : 'left'), (v) => app.setLook({ light: { side: v } }));
    const matchWarm = this.switchCtl('Colour to suit the machine', () => light().warm == null,
      (v) => app.setLook({ light: { warm: v ? null : app.lighting.machineWarm } }), 'Each machine has its own lamp; turn off to choose');
    const warm = this.slider('Warmth', 0, 1, 0.05, () => light().warm ?? app.lighting.machineWarm,
      (v, commit) => { app.lighting.set({ ...light(), warm: v }); if (commit) app.setLook({ light: { warm: v } }); },
      (v) => (v < 0.3 ? 'Cool' : v < 0.65 ? 'Neutral' : 'Warm'));
    const warmWrap = el('div', {}, warm);
    const lampWrap = el('div', {}, sideLamp);
    const winWrap = el('div', {}, sideWin);
    this.refreshers.push(() => {
      const m = light().mode;
      lampWrap.hidden = !(m === 'lamp' || m === 'candle' || m === 'clock');
      winWrap.hidden = m !== 'window';
      warmWrap.hidden = light().warm == null;
    });

    const props = this.switchCtl('A mug and pens on the desk', () => look().props, (v) => app.setLook({ props: v }),
      'Pick them up and they leave their mark: coffee rings, pencil and ink. Fitting a new ribbon gives you inky fingers.');

    // Saved looks.
    const list = el('div', { class: 'looks' });
    const renderLooks = () => {
      list.replaceChildren();
      const looks = app.prefs.looks;
      if (!looks.length) {
        list.append(el('p', { class: 'ctl-desc', text: 'Keep the desk, light, mug and background sound together, and switch back to them in one go.' }));
        return;
      }
      for (const [i, L] of looks.entries()) {
        list.append(el('div', { class: 'look-row' },
          el('button', { class: 'look-apply', type: 'button', onclick: () => this.applyLook(L) },
            el('span', { class: 'look-name', text: L.name }),
            el('span', { class: 'look-desc', text: this.describeLook(L) })),
          el('button', { class: 'btn icon small', type: 'button', 'aria-label': `Delete the look “${L.name}”`,
            onclick: () => { app.prefs.looks.splice(i, 1); app.savePrefs(); renderLooks(); } }, '✕')));
      }
    };
    this.refreshers.push(renderLooks);
    const save = this.button('Save this look', async () => {
      const t = await app.dialogs.prompt('Save this look', 'Name', `Look ${app.prefs.looks.length + 1}`);
      if (!t || !t.trim()) return;
      const mix = app.audio.mix;
      const L = { name: t.trim().slice(0, 40), desk: look().desk || 'auto', light: { ...light() }, props: !!look().props, bg: mix.bg || 'none', bgVol: mix.bgVol ?? 0.5 };
      const at = app.prefs.looks.findIndex((x) => x.name === L.name);
      if (at >= 0) app.prefs.looks[at] = L; else app.prefs.looks.push(L);
      app.prefs.looks = app.prefs.looks.slice(-30);
      app.savePrefs();
      renderLooks();
      app.ui.toast(`Saved “${L.name}”`, { ms: 2200 });
    });
    return this.makePage('look',
      desks, mode, lampWrap, winWrap, bright,
      this.more('Colour of the light', matchWarm, warmWrap),
      el('h3', { class: 'sub', text: 'On the desk' }),
      props,
      el('h3', { class: 'sub', text: 'Saved looks' }),
      list,
      el('div', { class: 'btnrow' }, save));
  }

  describeLook(L) {
    const desk = L.desk === 'auto' ? 'Machine’s desk' : DESKS[L.desk]?.name || 'Desk';
    const light = LIGHT_MODES.find(([id]) => id === L.light?.mode)?.[1] || 'Desk lamp';
    const bg = L.bg && L.bg !== 'none' ? BACKGROUNDS.find(([id]) => id === L.bg)?.[1] : '';
    return [desk, light.toLowerCase(), L.props ? 'mug and pens' : '', bg ? bg.toLowerCase() : ''].filter(Boolean).join(', ');
  }

  applyLook(L) {
    const app = this.app;
    app.setLook({ desk: L.desk || 'auto', light: { ...(L.light || {}) }, props: !!L.props });
    app.audio.ensure();
    app.audio.setMix({ bg: L.bg || 'none', bgVol: L.bgVol ?? 0.5 });
    app.savePrefs();
    this.refresh();
    app.ui.hint(`Switched to “${L.name}”`, 'look', 1800);
  }

  // ── realism ─────────────────────────────────────────────────────────
  buildRealism() {
    const app = this.app;
    const T = () => app.toggles;
    const name = nid('preset');
    const cards = Object.entries(PRESET_NAMES).map(([id, label]) => {
      const iid = nid('p');
      const input = el('input', { type: 'radio', name, id: iid, value: id });
      input.addEventListener('change', () => { if (input.checked) app.setPreset(id); });
      this.refreshers.push(() => { input.checked = app.doc.settings.preset === id; });
      return el('div', { class: 'pcard' }, input,
        el('label', { for: iid }, el('span', { class: 'pcard-title', text: label }), el('span', { class: 'pcard-desc', text: PRESET_HELP[id] })));
    });
    const custom = el('div', { class: 'custom-note', hidden: true },
      el('span', { text: 'You’ve adjusted some of these settings.' }),
      this.button('Undo my changes', () => app.setPreset(app.doc.settings.preset), 'small'));
    this.refreshers.push(() => { custom.hidden = !app.presetIsCustom(); });

    const jamWin = this.slider('How fast is too fast', 15, 90, 1, () => T().jamWindowMs ?? machineById(app.state.m).mechanics.jamWindowMs ?? 45,
      (v, commit) => { if (commit) app.setToggle('jamWindowMs', v); }, (v) => `${v} ms apart`);
    const jamWrap = el('div', {}, jamWin);
    this.refreshers.push(() => { jamWrap.hidden = !T().jams; });
    const position = this.seg('Show where the next letter goes', [['none', 'No'], ['notch', 'A small notch'], ['line', 'An underline']],
      () => (T().caret ? 'line' : T().marker ? 'notch' : 'none'),
      (v) => { app.setToggle('marker', v === 'notch'); app.setToggle('caret', v === 'line'); });
    return this.makePage('realism',
      el('p', { class: 'intro', text: 'How much like a real typewriter it behaves.' }),
      el('div', { class: 'pcards', role: 'radiogroup', 'aria-label': 'Realism' }, cards),
      custom,
      this.more('Fine-tune',
        this.switchCtl('Undo', () => T().undo, (v) => app.setToggle('undo', v), `${MOD}+Z takes back the last thing you did`),
        this.switchCtl('Jams if you type too fast', () => T().jams, (v) => app.setToggle('jams', v), 'Two keys hit too close together lock their typebars'),
        jamWrap,
        this.switchCtl('Only the keys the machine had', () => T().strict, (v) => app.setToggle('strict', v), 'Missing keys do nothing, like the 1 on the Underwood'),
        this.seg('At the right margin', [['hard', 'Stop'], ['soft', 'Start a new line']], () => T().marginLock, (v) => app.setToggle('marginLock', v)),
        this.seg('Ribbon fades with use', [['full', 'Like real'], ['gentle', 'Slowly'], ['off', 'Never']], () => T().wear, (v) => app.setToggle('wear', v)),
        this.slider('Uneven ink', 0, 100, 5, () => Math.round(T().imperfection * 100), (v, commit) => { if (commit) app.setToggle('imperfection', v / 100); }, (v) => `${v} %`),
        this.switchCtl('Letters appear instantly', () => T().instantInk, (v) => app.setToggle('instantInk', v), 'Skip the moment the typebar takes to reach the paper'),
        this.switchCtl('Letters clog with ink', () => !!T().clog, (v) => app.setToggle('clog', v), 'After a few hundred strikes the e, a and o start filling in; the type brush on the right cleans them'),
        position,
        this.switchCtl('Hide the line under the roller', () => T().blind !== false, (v) => app.setToggle('blind', v), 'Sholes & Glidden only')));
  }

  // ── sound ───────────────────────────────────────────────────────────
  buildSound() {
    const app = this.app;
    const mix = () => app.audio.mix;
    const pct = (v) => `${Math.round(v * 100)} %`;
    const sl = (label, key) => this.slider(label, 0, 1, 0.05, () => mix()[key], (v, commit) => { app.audio.setMix({ [key]: v }); if (commit) { app.savePrefs(); app.topbar?.refresh(); } }, pct);
    const bg = this.seg('In the background', BACKGROUNDS, () => mix().bg || 'none', (v) => { app.audio.ensure(); app.audio.setMix({ bg: v }); app.savePrefs(); this.refresh(); },
      { describe: 'A quiet loop under the typing, made on the spot rather than recorded.' });
    const bgVol = sl('Background volume', 'bgVol');
    const bgVolWrap = el('div', {}, bgVol);
    this.refreshers.push(() => { bgVolWrap.hidden = !mix().bg || mix().bg === 'none'; });
    return this.makePage('sound',
      sl('Volume', 'master'),
      this.switchCtl('Mute', () => mix().muted, (v) => { app.audio.setMix({ muted: v }); app.savePrefs(); app.updateBadges(); },
        HAS_KEYBOARD ? 'Or press M while this menu is open' : ''),
      bg, bgVolWrap,
      this.more('Mix',
        sl('Keys', 'keys'), sl('Bell', 'bell'), sl('Carriage and paper', 'carriage'), sl('Motor hum', 'ambience'),
        this.switchCtl('Room echo', () => mix().reverb, (v) => { app.audio.setMix({ reverb: v }); app.savePrefs(); })));
  }

  // ── documents ───────────────────────────────────────────────────────
  buildDocuments() {
    const app = this.app;
    this.curTitle = el('h3', { class: 'cur-title' });
    this.statsEl = el('dl', { class: 'stats' });
    this.docList = el('ul', { class: 'doclist', 'aria-label': 'All documents' });
    const file = el('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', class: 'visually-hidden', id: 'import-file' });
    file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) importFile(app, f); });
    return this.makePage('documents',
      el('div', { class: 'curdoc' },
        el('div', { class: 'curdoc-head' }, this.curTitle, this.button('Rename', () => app.renameDoc(app.doc.id), 'small')),
        this.statsEl),
      el('div', { class: 'stack' },
        this.action('Replay your typing', 'Watch this document being typed again, with sound', () => { this.close(); app.replay.openPanel(); }, keyOf('replay')),
        this.action('Your files', 'The desk, the filing cabinet, the shelf, the letter tray and the bin', () => { this.close(); app.files.open('desk'); }, keyOf('open')),
        this.action('New document', 'Starts a fresh stack of paper', () => app.newDocument(), keyOf('newDoc')),
        this.action('Start screen', 'Carry on, start something new, or go to typing class', () => { this.close(); app.start.show(); })),
      el('h3', { class: 'sub', text: 'All documents' }),
      this.docList,
      el('h3', { class: 'sub', text: 'Bring text in' }),
      el('div', { class: 'stack' },
        el('label', { class: 'arow', for: 'import-file', tabindex: '0', role: 'button', onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } } },
          el('span', { class: 'arow-text' }, el('span', { class: 'arow-label', text: 'Open a file' }),
            el('span', { class: 'arow-desc', text: 'A Platen backup (.platen.json), or a .txt file to type out' })), file),
        this.action('Type out some text', 'Paste text and the machine types it for you', () => app.autotype.dialog())),
      el('p', { class: 'ctl-desc', text: 'You can also drop a file anywhere on the desk.' }));
  }

  async renderDocs() {
    const app = this.app;
    // What's in the bin is in the bin: fish it out from there.
    const docs = app.store.listDocs().filter((d) => d.id !== app.doc.id && placeOf(d) !== 'bin');
    this.docList.replaceChildren(...(docs.length ? docs.map((d) => {
      const img = el('img', { class: 'dthumb', alt: '', width: '36', height: '51' });
      const actions = el('div', { class: 'dactions', hidden: true },
        this.button('Rename', () => app.renameDoc(d.id), 'small'),
        this.button('Duplicate', () => app.duplicateDoc(d.id), 'small'),
        this.button('Throw away', () => app.deleteDoc(d.id), 'small danger'));
      const more = el('button', { class: 'btn icon dmore', type: 'button', 'aria-label': `More for “${d.title || 'Untitled'}”`, 'aria-expanded': 'false',
        onclick: () => { actions.hidden = !actions.hidden; more.setAttribute('aria-expanded', String(!actions.hidden)); } }, '⋯');
      const li = el('li', { class: 'ditem' },
        el('div', { class: 'drow' },
          el('button', { class: 'dopen', type: 'button', onclick: () => app.openDocument(d.id) },
            img,
            el('span', { class: 'dtext' },
              el('span', { class: 'dtitle', text: d.title || 'Untitled' }),
              el('span', { class: 'dmeta', text: `${placeOf(d) !== 'desk' ? `${WHERE[placeOf(d)](d)}. ` : ''}${d.pages || 1} ${d.pages === 1 || !d.pages ? 'sheet' : 'sheets'}, ${(d.words || 0).toLocaleString('en-GB')} words, ${fmtDateTime(d.updated)}` }))),
          more),
        actions);
      app.store.getMeta(d.id).then((meta) => {
        const t = meta && meta.thumb;
        if (typeof t === 'string' && t.startsWith('data:image/jpeg;base64,')) img.src = t;
      });
      return li;
    }) : [el('li', { class: 'empty', text: 'This is your only document. New document starts another.' })]));
    app.archive.changed(); // keep the files in step if they're open
  }

  refreshStats() {
    if (!this.isOpen || this.page !== 'documents') return;
    const s = this.app.stats.snapshot();
    this.curTitle.textContent = this.app.doc.title || 'Untitled';
    const rows = [['Words', s.words.toLocaleString('en-GB')], ['Sheets', s.sheets], ['Typing speed', `${s.wpm} wpm`], ['This session', fmtDuration(s.session)]];
    this.statsEl.replaceChildren(...rows.map(([k, v]) => el('div', {}, el('dt', { text: k }), el('dd', { text: String(v) }))));
  }

  // ── export ──────────────────────────────────────────────────────────
  buildExport() {
    const app = this.app;
    const ex = app.exporter;
    const transparent = el('input', { type: 'checkbox' });
    const withCarbon = el('input', { type: 'checkbox', checked: true });
    this.dlButtons = el('div', { class: 'stack' },
      this.action('PDF', 'Every sheet, ready to print or send', () => ex.run('PDF export', () => ex.pdf({ carbon: withCarbon.checked })), keyOf('pdf')),
      this.action('Image (PNG)', 'Each sheet as a high-resolution picture', () => ex.run('PNG export', () => ex.png({ transparent: transparent.checked, carbon: withCarbon.checked }))),
      this.action('Text file', 'Just the words, as a .txt file', () => ex.run('Text export', () => ex.txt())),
      this.action('Backup', 'A .platen.json file you can open again later, with its full history', () => ex.run('Backup', () => ex.backup())));
    this.dlOpts = this.more('Options',
      el('label', { class: 'check' }, transparent, el('span', { text: 'Images: ink only, on a transparent background' })),
      el('label', { class: 'check' }, withCarbon, el('span', { text: 'Include carbon copies' })));
    this.dlNote = el('p', { class: 'ctl-desc' });
    this.exportStatus = el('p', { class: 'small export-status', role: 'status', 'aria-live': 'polite' });
    this.preview = el('div', { class: 'stack' }, this.action('Show the sheets as images', 'Save them from there', () => ex.run('Preview', () => ex.previewPng())));
    return this.makePage('export',
      el('p', { class: 'intro', text: 'Save your pages to this device.' }),
      this.dlButtons, this.preview, this.dlNote, this.exportStatus,
      el('div', { class: 'stack' }, this.action('Copy the text', 'To paste somewhere else', () => ex.copyText())),
      this.dlOpts);
  }

  setExportStatus(text) { this.exportStatus.textContent = text; }

  async refreshExport() {
    const dl = await this.app.exporter.downloads();
    this.dlButtons.hidden = !dl;
    this.dlOpts.hidden = !dl;
    this.preview.hidden = !!dl;
    this.dlNote.textContent = dl ? 'Your browser may ask before saving each file.' : 'Saving files isn’t available here. Show the sheets as images and save them from there, or copy the text.';
  }

  // ── keyboard shortcuts ──────────────────────────────────────────────
  buildKeys() {
    const app = this.app;
    const tables = KEYMAP.map(([group, rows]) => el('div', { class: 'kgroup' },
      el('h3', { class: 'sub', text: group }),
      el('table', { class: 'keys' }, el('tbody', {}, shortcutRows(rows).map((r) => el('tr', {},
        el('th', { scope: 'row' }, r.keys.map((k) => el('kbd', { text: k }))), el('td', { text: r.label })))))));
    return this.makePage('keys',
      el('p', { class: 'ctl-desc keys-scheme', text: SCHEME }),
      this.switchCtl('Show the shortcut card on the desk', () => app.keysHelp.visible, (v) => app.keysHelp.set(v, true), `${keyHint('keys').slice(2, -1)} shows or hides it`),
      ...tables,
      el('p', { class: 'ctl-desc', text: `Zoom with ${MOD}+scroll or a pinch; drag or scroll to look around the page.` }));
  }

  refresh() {
    for (const r of this.refreshers) r();
    this.refreshStats();
    if (this.page === 'export') this.refreshExport();
    this.app.topbar?.refresh();
  }
}
