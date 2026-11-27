// The stamp tray: opens from the stamp button in the top bar. Pick a stamp
// (or make your own) and an ink, or a black marker or redaction tape, then
// use it on the paper. Choosing something closes the tray and puts it in your hand.

import { el } from '../util.js';
import { STAMPS, STAMP_INKS, REDACTION_CODES } from '../profiles.js';
import { stampPreview } from '../render/marks.js';
import { stampDate } from '../features/props.js';

const INK_NAMES = [['auto', 'Each stamp’s own'], ['red', 'Red'], ['blue', 'Blue'], ['purple', 'Purple'], ['black', 'Black'], ['green', 'Green']];
export const DEFAULT_STAMP_PREFS = Object.freeze({ ink: 'auto', code: 'none', custom: Object.freeze([]) });

export class StampTray {
  constructor(app) {
    this.app = app;
    this.btn = document.querySelector('#tb-stamps');
    this.el = document.querySelector('#tray');
    this.open = false;
    this.cells = [];
    this.btn.addEventListener('click', () => this.toggle());
    this.build();
    // A press anywhere else closes it.
    document.addEventListener('pointerdown', (e) => {
      if (this.open && !this.el.contains(e.target) && !this.btn.contains(e.target)) this.close(false);
    }, true);
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); } });
  }

  get prefs() {
    const p = this.app.prefs;
    if (!p.stamps) p.stamps = { ...DEFAULT_STAMP_PREFS, custom: [] };
    return p.stamps;
  }

  toggle() { this.open ? this.close() : this.show(); }

  show() {
    this.open = true;
    this.el.hidden = false;
    this.btn.setAttribute('aria-expanded', 'true');
    this.place();
    this.refresh();
    requestAnimationFrame(() => this.el.querySelector('.tray-stamp')?.focus({ preventScroll: true }));
  }

  close(refocus = true) {
    if (!this.open) return;
    this.open = false;
    this.el.hidden = true;
    this.btn.setAttribute('aria-expanded', 'false');
    if (refocus) this.app.input.focus();
  }

  /** Just under the button, kept on screen. */
  place() {
    const r = this.btn.getBoundingClientRect();
    if (innerWidth < 520) { this.el.style.left = '8px'; this.el.style.right = '8px'; this.el.style.width = 'auto'; }
    else { this.el.style.left = 'auto'; this.el.style.right = `${Math.max(8, innerWidth - r.right)}px`; this.el.style.width = ''; }
    this.el.style.top = `${r.bottom + 8}px`;
  }

  inkFor(def) { return this.prefs.ink === 'auto' ? def : this.prefs.ink; }

  build() {
    const close = el('button', { class: 'btn icon tray-close', type: 'button', 'aria-label': 'Close', onclick: () => this.close() }, '✕');
    this.grid = el('div', { class: 'tray-grid' });
    const name = `ink-${Math.random().toString(36).slice(2, 7)}`;
    this.inkInputs = INK_NAMES.map(([id, label]) => {
      const input = el('input', { type: 'radio', name, id: `${name}-${id}`, value: id });
      input.addEventListener('change', () => { if (input.checked) { this.prefs.ink = id; this.app.savePrefs(); this.renderGrid(); } });
      const sw = el('span', { class: 'ink-dot', 'aria-hidden': 'true' });
      sw.style.background = id === 'auto' ? 'conic-gradient(#b8212b 0 25%, #22489a 0 50%, #5b3a8e 0 75%, #1f1f22 0)' : STAMP_INKS[id];
      return [input, el('label', { for: `${name}-${id}`, title: label }, sw, el('span', { class: 'sr', text: label }))];
    });
    const inks = el('div', { class: 'tray-inks', role: 'radiogroup', 'aria-label': 'Ink' }, el('span', { class: 'tray-label', text: 'Ink' }), ...this.inkInputs.flat());
    const own = el('button', { class: 'btn small tray-own', type: 'button', onclick: () => this.makeOwn() }, 'Make your own stamp…');
    const tool = (id, label, desc) => el('button', { class: 'tray-tool', type: 'button', 'data-tool': id, onclick: () => this.take(id) },
      el('span', { class: `tool-swatch ${id}`, 'aria-hidden': 'true' }), el('span', { class: 'tool-text' }, el('span', { class: 'tool-label', text: label }), el('span', { class: 'tool-desc', text: desc })));
    this.codeSel = el('select', { 'aria-label': 'Reason code in the margin' },
      el('option', { value: 'none', text: 'None' }), ...REDACTION_CODES.map((c) => el('option', { value: c, text: c })));
    this.codeSel.addEventListener('change', () => { this.prefs.code = this.codeSel.value; this.app.savePrefs(); });
    this.el.append(
      el('div', { class: 'tray-head' }, el('h2', { text: 'Stamps' }), close),
      this.grid, inks, own,
      el('h2', { class: 'tray-sub', text: 'Black it out' }),
      el('div', { class: 'tray-tools' },
        tool('marker', 'Black marker', 'Felt-tip, a little streaky'),
        tool('tape', 'Redaction tape', 'Solid black')),
      el('label', { class: 'tray-code' }, el('span', { text: 'Code in the margin' }), this.codeSel,
        el('small', { text: 'Like the exemption codes beside blacked-out passages in released government files.' })),
      el('p', { class: 'tray-help', text: 'Pick one, then use it on the paper. Drag across text to black it out, or click a word. Undo takes back the last one.' }));
  }

  /** Every stamp, drawn as it would print, in the ink it will use. */
  renderGrid() {
    const custom = this.prefs.custom.map((lines) => [lines, lines.length > 1 ? 'double' : 'box', 'red', true]);
    const list = [...STAMPS, ...custom];
    this.grid.replaceChildren();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const [lines, st, def, mine] of list) {
      const c = this.inkFor(def);
      const cv = el('canvas', { 'aria-hidden': 'true' });
      const CW = 104, CH = 46;
      cv.width = CW * dpr; cv.height = CH * dpr;
      const pv = stampPreview({ st, lines: lines.map((l) => (l === '@date' ? stampDate() : l)), c, sz: 1, seed: 4242 + lines.join('').length * 31 }, 3);
      const g = cv.getContext('2d');
      const k = Math.min((CW - 8) / pv.W, (CH - 6) / pv.H) * dpr;
      g.drawImage(pv.canvas, (cv.width - pv.W * k) / 2, (cv.height - pv.H * k) / 2, pv.W * k, pv.H * k);
      const label = lines.map((l) => (l === '@date' ? 'with today’s date' : l)).join(' ');
      const b = el('button', { class: 'tray-stamp', type: 'button', 'aria-label': `${label} stamp`, title: label, onclick: () => this.take('stamp', { st, lines, c, sz: 1 }) }, cv);
      if (mine) {
        const rm = el('button', { class: 'tray-rm', type: 'button', 'aria-label': `Remove the ${label} stamp`, onclick: (e) => { e.stopPropagation(); this.prefs.custom = this.prefs.custom.filter((x) => x !== lines); this.app.savePrefs(); this.renderGrid(); } }, '✕');
        this.grid.append(el('div', { class: 'tray-cell' }, b, rm));
      } else this.grid.append(b);
    }
  }

  async makeOwn() {
    const t = await this.app.dialogs.prompt('Make your own stamp', 'Wording (put a / between two lines)', 'FOR YOUR EYES ONLY');
    const lines = (t || '').toUpperCase().split('/').map((s) => s.trim().slice(0, 28)).filter(Boolean).slice(0, 2);
    if (!lines.length) return;
    this.prefs.custom = [...this.prefs.custom.filter((x) => x.join('/') !== lines.join('/')), lines].slice(-6);
    this.app.savePrefs();
    this.renderGrid();
    this.take('stamp', { st: lines.length > 1 ? 'double' : 'box', lines, c: this.inkFor('red'), sz: 1 });
  }

  take(id, spec) {
    this.close();
    this.app.props.pickUp(id, null, null, spec);
  }

  refresh() {
    if (!this.open) return;
    for (const [input] of this.inkInputs) input.checked = input.value === this.prefs.ink;
    this.codeSel.value = this.prefs.code;
    this.renderGrid();
  }
}
