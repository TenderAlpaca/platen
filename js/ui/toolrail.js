// The tool rail on the right edge of the desk, the mirror of the sheets tab on
// the left: what a typist keeps within reach. Grouped as they'd be on a desk:
//   to write with — pencil, fountain pen
//   to correct with — correction fluid, a correction tab, the typewriter eraser
//   the office — black marker, redaction tape, rubber stamps
//   for the machine — loupe, line gauge, type brush
//   the coffee and the iron (for sheets fished out of the bin)
//   to send it — ditto copies, an envelope
// A tool's button puts it in your hand; pressing it again puts it down (so do
// Esc and a click on the desk). The correction tab and the gauge are switched
// in and out; the brush, ditto and envelope open a card or a dialog.

import { el } from '../util.js';
import { REDACTION_CODES, machineById } from '../profiles.js';
import { clogLevel, CLOG_START } from '../model.js';
import { keyHint } from './shortcuts.js';

const S = (d) => `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">${d}</svg>`;
const ICONS = {
  // Drawn at 45°, tip down-left, like the pencil and pen lying on the desk.
  pencil: S('<g transform="rotate(45 10 10)"><rect x="7.9" y="2.2" width="4.2" height="3.4" rx="1"/><path d="M7.9 5.6h4.2v7.3L10 17.4l-2.1-4.5z"/><path d="M10 5.6v7.3"/><path d="M9.3 15.9 10 17.4l.7-1.5z" fill="currentColor"/></g>'),
  // A fountain pen's nib: the breather hole and the slit down to the point.
  pen: S('<g transform="rotate(45 10 10)"><path d="M6.6 2.6h6.8v2.2c0 2.6 1.3 3.6 1.3 5.6 0 2.2-2.3 4.3-4.7 7-2.4-2.7-4.7-4.8-4.7-7 0-2 1.3-3 1.3-5.6z"/><circle cx="10" cy="9.2" r="1.1"/><path d="M10 10.3v6.6"/></g>'),
  // A little bottle with its brush cap, and a drop.
  fluid: S('<path d="M6 10.2h7.4v6.3a1.3 1.3 0 0 1-1.3 1.3H7.3A1.3 1.3 0 0 1 6 16.5z"/><path d="M7.4 10.2V4.6a.9.9 0 0 1 .9-.9h2.8a.9.9 0 0 1 .9.9v5.6"/><path d="M7.4 6.2h4.6"/><path d="M15.6 2.8c1 1.3 1.5 2.1 1.5 2.9a1.5 1.5 0 0 1-3 0c0-.8.5-1.6 1.5-2.9z" fill="currentColor" stroke="none"/>'),
  // A correction tab: a slip, its lower half coated.
  ctab: S('<rect x="5" y="2.8" width="10" height="14.4" rx="1"/><rect x="5" y="10" width="10" height="7.2" rx="1" fill="currentColor" fill-opacity=".35" stroke="none"/><path d="M7.4 5.8h5.2M7.4 7.8h3.6"/>'),
  // The round typewriter eraser, with its brush.
  eraser: S('<ellipse cx="7" cy="13.2" rx="4.4" ry="2.4" transform="rotate(-40 7 13.2)"/><path d="M9.2 11.2 14.6 5.8"/><path d="M14 4.4l2.6 2.6M15.2 3.6l1.6 1.6M13.2 5.6l1.8 1.8"/>'),
  marker: S('<g transform="rotate(45 10 10)"><rect x="7" y="2.4" width="6" height="10.6" rx="1.3"/><path d="M7 6.6h6"/><path d="M8.2 13h3.6l-.5 3.6H8.9z" fill="currentColor"/></g>'),
  tape: S('<path d="M3 5h14M3 15h8.5"/><rect x="3" y="8" width="14" height="4" rx=".6" fill="currentColor" stroke="none"/>'),
  stamp: S('<path d="M8 3.2h4a1.3 1.3 0 0 1 1.3 1.3c0 1.6-1.1 2.4-1.3 4.2v1.6h3.4a1.6 1.6 0 0 1 1.6 1.6V14H3v-2.1a1.6 1.6 0 0 1 1.6-1.6H8V8.7C7.8 6.9 6.7 6.1 6.7 4.5A1.3 1.3 0 0 1 8 3.2Z"/><path d="M4 16.6h12"/>'),
  loupe: S('<circle cx="8.4" cy="8.4" r="5.2"/><path d="M12.2 12.2 17 17"/><path d="M6 6.6a3 3 0 0 1 2-1.4"/>'),
  gauge: S('<rect x="2.6" y="6.4" width="14.8" height="7.2" rx="1"/><path d="M5.2 6.4v2.6M7.6 6.4v1.6M10 6.4v2.6M12.4 6.4v1.6M14.8 6.4v2.6"/>'),
  // A stiff type brush: bristles under a wooden back.
  // A dial with its needle.
  speedo: S('<path d="M3.4 14a6.6 6.6 0 1 1 13.2 0"/><path d="M10 14l3.4-4.4"/><circle cx="10" cy="14" r="1.1" fill="currentColor" stroke="none"/><path d="M5.3 9.3l.9.7M10 7.1v1.1M14.7 9.3l-.9.7"/>'),
  // A stopwatch: the typing teacher's.
  lessons: S('<circle cx="10" cy="11.4" r="6"/><path d="M10 11.4V8.2M8.3 2.8h3.4M10 2.8v2.6M15 6.3l1.3-1.3"/>'),
  brush: S('<path d="M3 8.6h9.4a1.4 1.4 0 0 1 1.4 1.4v.6H3z"/><path d="M13.8 9.6 17.4 8"/><path d="M4.2 10.6v4.6M6.2 10.6v4.6M8.2 10.6v4.6M10.2 10.6v4.6M12.2 10.6v4.6"/>'),
  mug: S('<path d="M3.8 8h10v5.3a3.4 3.4 0 0 1-3.4 3.4H7.2a3.4 3.4 0 0 1-3.4-3.4z"/><path d="M13.8 9.4h1.1a1.9 1.9 0 0 1 0 3.8h-1.1"/><path d="M7 2.8c-.7.9.7 1.6 0 2.7M10.6 2.8c-.7.9.7 1.6 0 2.7"/>'),
  // A flat iron from the side: pointed sole, handle loop, a wisp of steam.
  iron: S('<path d="M2.8 15.2h14a.8.8 0 0 0 .8-.8v-1.2c0-2.6-2-4.4-4.6-4.4H8.4c-2.6 0-4.6 2.4-5.6 6.4z"/><path d="M8.8 8.8V6.4a1 1 0 0 1 1-1h4.6a1 1 0 0 1 1 1v2.8"/><path d="M5.4 4.4c-.6.8.6 1.4 0 2.3"/>'),
  // A run of copies: sheets fanned off the drum.
  ditto: S('<path d="M7 4.6h8.4a1 1 0 0 1 1 1v10.8a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5.6a1 1 0 0 1 1-1z"/><path d="M3.6 14.6V3.6a1 1 0 0 1 1-1h8.2"/><path d="M8.4 8.2h5.6M8.4 10.6h5.6M8.4 13h3.4"/>'),
  envelope: S('<rect x="2.6" y="4.8" width="14.8" height="10.4" rx="1"/><path d="M2.8 5.4 10 11l7.2-5.6"/>'),
  // A window, four panes, and a sheet held up in front of it.
  window: S('<rect x="2.6" y="2.6" width="14.8" height="14.8" rx="1"/><path d="M10 2.6v4M2.6 10h3.6M13.8 10h3.6M10 17.4v-2"/><path d="M6.4 5.6h7.2v9.6H6.4z" fill="currentColor" fill-opacity=".2"/><path d="M8 8.4h4M8 10.4h4M8 12.4h2.6"/>'),
  // A lighter, lid open, flame up.
  lighter: S('<rect x="5.6" y="9.4" width="8.2" height="8.2" rx="1.2"/><path d="M5.6 11.6h8.2"/><path d="M8.2 9.4V7.2h3v2.2"/><path d="M9.7 6.4c-1.3-1-1.3-2.6 0-3.8.2 1 1.4 1.4 1.4 2.6a1.4 1.4 0 0 1-1.4 1.2z" fill="currentColor" fill-opacity=".35"/>'),
};
const GROUPS = [
  [['pencil', 'Pencil'], ['pen', 'Fountain pen']],
  [['fluid', 'Correction fluid'], ['ctab', 'Correction tab'], ['eraser', 'Typewriter eraser']],
  [['marker', 'Black marker'], ['tape', 'Redaction tape'], ['stamp', 'Stamps']],
  [['loupe', 'Loupe'], ['window', 'Hold it up to the light'], ['gauge', 'Line gauge'], ['speedo', 'Speed gauge'], ['brush', 'Type brush']],
  [['mug', 'Coffee'], ['iron', 'Iron'], ['lighter', 'Lighter']],
  [['lessons', 'Typing assignments'], ['ditto', 'Ditto copies'], ['envelope', 'Put it in an envelope']],
];
const HELD = new Set(['pencil', 'pen', 'fluid', 'eraser', 'marker', 'tape', 'loupe', 'mug', 'iron', 'lighter']);
// On a phone the rail folds into one handle (a cup of pencils) and opens when you need it.
const NARROW = matchMedia('(max-width: 600px)');
const CUP = S('<path d="M5 9.4h10l-1.1 7.7a1 1 0 0 1-1 .9H7.1a1 1 0 0 1-1-.9z"/><path d="M8 9.4 6.6 3.2M10.8 9.4l.5-6.6M13.4 9.4l2.1-4.8"/>');

export class ToolRail {
  constructor(app) {
    this.app = app;
    this.el = document.querySelector('#rail');
    this.btns = new Map();
    this.handle = el('button', { class: 'rail-handle', type: 'button', 'aria-label': 'Tools', title: 'Tools', 'aria-expanded': 'false' });
    this.handle.innerHTML = CUP;
    this.handle.addEventListener('click', () => this.fold(this.el.classList.contains('open')));
    this.el.append(this.handle);
    GROUPS.forEach((group, gi) => {
      if (gi) this.el.append(el('span', { class: 'rail-sep', 'aria-hidden': 'true' }));
      for (const [id, label] of group) {
        const b = el('button', { class: 'rail-btn', type: 'button', 'data-tool': id, 'aria-label': label, title: label + keyHint(`tool:${id}`) });
        if (id === 'stamp' || id === 'brush') { b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false'); }
        if (id === 'ditto' || id === 'envelope' || id === 'lessons' || id === 'window') b.setAttribute('aria-haspopup', 'dialog');
        else if (id !== 'brush') b.setAttribute('aria-pressed', 'false');
        b.innerHTML = ICONS[id];
        b.addEventListener('click', () => this.choose(id));
        this.btns.set(id, b);
        this.el.append(b);
      }
    });
    // The margin code, beside the marker or tape while one is in your hand.
    this.codeSel = el('select', { 'aria-label': 'Code in the margin' },
      el('option', { value: 'none', text: 'None' }), ...REDACTION_CODES.map((c) => el('option', { value: c, text: c })));
    this.codeSel.addEventListener('change', () => {
      this.app.stampTray.prefs.code = this.codeSel.value;
      this.app.savePrefs();
      this.app.input.focus();
    });
    this.card = el('div', { id: 'railcard', hidden: true, title: 'Like the exemption codes beside blacked-out passages in released government files' },
      el('span', { class: 'railcard-label', text: 'Code in the margin' }), this.codeSel);
    // The pencil: its point, or held flat to shade (which makes rubbings of what's pressed into the paper).
    const way = (side, label) => el('button', { type: 'button', class: 'btn small', 'aria-pressed': 'false', 'data-side': side ? '1' : '0',
      onclick: () => { this.app.props.setSide(side); this.app.input.focus(); } }, label);
    this.pencilCard = el('div', { id: 'pencilcard', class: 'railcard-like', hidden: true, role: 'group', 'aria-label': 'Pencil' },
      way(false, 'Point'), way(true, 'On its side'));
    this.el.after(this.pencilCard);
    // The type brush: which letters are filling in, and a button to brush them out.
    this.brushCard = el('div', { id: 'brushcard', class: 'railpanel', hidden: true, role: 'dialog', 'aria-label': 'Type brush' });
    this.el.after(this.card, this.brushCard);
    document.addEventListener('pointerdown', (e) => {
      if (this.el.classList.contains('open') && !this.el.contains(e.target)) this.fold(true);
      if (!this.brushCard.hidden && !this.brushCard.contains(e.target) && !this.btns.get('brush').contains(e.target)) this.closeBrush(false);
    }, true);
    this.brushCard.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeBrush(); } });
    addEventListener('resize', () => this.sync());
  }

  /** Phone: open or fold the rail. */
  fold(shut) {
    this.el.classList.toggle('open', !shut);
    this.handle.setAttribute('aria-expanded', String(!shut));
    if (!shut) requestAnimationFrame(() => this.el.querySelector('.rail-btn')?.focus({ preventScroll: true }));
  }

  /** A tool's button, or its Alt + letter (then it comes to the pointer if it's over the desk). */
  choose(id, fromKey) {
    const app = this.app, P = app.props;
    if (NARROW.matches) this.fold(true);
    if (id !== 'brush') this.closeBrush(false);
    if (id === 'stamp') {
      if (app.stampTray.open) { app.stampTray.close(); return; }
      if (P.held === 'stamp') { P.putDown(); app.input.focus(); return; }
      app.stampTray.show();
      return;
    }
    app.stampTray.close(false);
    if (id === 'ctab') { this.correctionTab(); return; }
    if (id === 'gauge') { app.gauge.toggle(); app.input.focus(); return; }
    if (id === 'speedo') { app.speedo.toggle(); app.input.focus(); return; }
    if (id === 'lessons') { if (P.held) P.putDown(true); app.lessons.open(); return; }
    if (id === 'brush') { this.brushCard.hidden ? this.openBrush() : this.closeBrush(); return; }
    if (id === 'ditto') { if (P.held) P.putDown(true); app.post.ditto(); return; }
    if (id === 'envelope') { if (P.held) P.putDown(true); app.post.envelope(); return; }
    if (id === 'window') { if (P.held) P.putDown(true); app.window.open(); return; }
    if (id === 'pencilside') {
      // Alt+Shift+P: the pencil on its side (or back on its point, if it already is).
      if (P.held === 'pencil') P.setSide(!P.side);
      else { const r = this.anchor('pencil'); P.side = true; P.pickUp('pencil', fromKey && P.ptr ? P.ptr.x : r.left, fromKey && P.ptr ? P.ptr.y : r.top); }
      app.input.focus();
      return;
    }
    if (P.held === id) P.putDown();
    else {
      // It starts at its button and follows the pointer onto the desk.
      const r = this.anchor(id);
      const at = fromKey && P.ptr ? P.ptr : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      P.pickUp(id, at.x, at.y);
    }
    app.input.focus();
  }

  /** In front of the ribbon, or out. Recorded in the document, so replay shows it too. */
  correctionTab() {
    const app = this.app;
    if (app.replay.open || app.loading) return;
    const on = !app.state.ctab;
    app.append({ t: app.docT(), k: 'ctab', on });
    app.audio.ensure();
    app.audio.lever();
    if (on) app.ui.hint('Correction tab in front of the ribbon: backspace to the mistake and type the same letters again to cover them, then take the tab out', 'ctab', 6500);
    else app.ui.hint('Correction tab out: type the right letters', 'ctab', 2600);
    this.sync();
    app.input.focus();
  }

  anchor(id) { return this.btns.get(id).getBoundingClientRect(); }

  /** Pressed buttons follow what's in your hand and what's switched in. */
  sync() {
    const app = this.app, held = app.props?.held, open = !!app.stampTray?.open;
    for (const [id, b] of this.btns) {
      if (HELD.has(id)) b.setAttribute('aria-pressed', String(held === id));
      if (id === 'stamp') { b.setAttribute('aria-pressed', String(held === 'stamp')); b.setAttribute('aria-expanded', String(open)); }
      if (id === 'ctab') b.setAttribute('aria-pressed', String(!!app.state?.ctab));
      if (id === 'gauge') b.setAttribute('aria-pressed', String(!!app.gauge?.on));
      if (id === 'speedo') b.setAttribute('aria-pressed', String(!!app.speedo?.on));
      if (id === 'lessons') b.classList.toggle('busy', !!app.lessons?.running);
      if (id === 'brush') b.setAttribute('aria-expanded', String(!this.brushCard.hidden));
    }
    // A dot on the brush once letters are filling in.
    const worst = this.clogged()[0];
    this.btns.get('brush').classList.toggle('needs', !!worst && worst.lv >= 0.3);
    const redacting = held === 'marker' || held === 'tape';
    this.card.hidden = !redacting || open;
    if (!this.card.hidden) {
      this.codeSel.value = app.stampTray?.prefs.code || 'none';
      this.placeBeside(this.card, held, true);
    }
    if (!this.brushCard.hidden) this.placeBeside(this.brushCard, 'brush');
    this.pencilCard.hidden = held !== 'pencil';
    if (!this.pencilCard.hidden) {
      for (const b of this.pencilCard.querySelectorAll('button')) b.setAttribute('aria-pressed', String((b.dataset.side === '1') === !!app.props.side));
      this.placeBeside(this.pencilCard, 'pencil', true);
    }
  }

  placeBeside(card, id, centred) {
    const r = this.anchor(id), rail = this.el.getBoundingClientRect();
    card.style.right = `${innerWidth - rail.left + 8}px`;
    // (Clear of the top bar: the pencil's button is the first on the rail.)
    if (centred) { card.style.top = `${Math.max(r.top + r.height / 2, 92)}px`; return; }
    const h = card.offsetHeight;
    card.style.top = `${Math.max(62, Math.min(r.top + r.height / 2 - h / 2, innerHeight - h - 12))}px`;
  }

  /** Letters on the current machine with ink in their counters, worst first. */
  clogged() {
    const S = this.app.state;
    if (!S || !S.clog) return [];
    const c = S.clog[S.m] || {};
    return Object.entries(c).map(([ch, n]) => ({ ch, n, lv: clogLevel(n) })).filter((x) => x.n > CLOG_START * 0.6).sort((a, b) => b.n - a.n);
  }

  openBrush() {
    this.renderBrush();
    this.brushCard.hidden = false;
    this.sync();
    requestAnimationFrame(() => this.brushCard.querySelector('button.primary:not(:disabled), .tray-close')?.focus({ preventScroll: true }));
  }

  closeBrush(refocus = true) {
    if (this.brushCard.hidden) return;
    this.brushCard.hidden = true;
    this.sync();
    if (refocus) this.app.input.focus();
  }

  renderBrush() {
    const app = this.app, S = app.state;
    const on = !!app.toggles?.clog;
    const list = this.clogged().filter((x) => x.lv > 0).slice(0, 6);
    const name = machineById(S.m).name;
    const close = el('button', { class: 'btn icon tray-close', type: 'button', 'aria-label': 'Close', onclick: () => this.closeBrush() }, '✕');
    const body = [];
    if (!on) body.push(el('p', { class: 'rp-text', text: 'With the current Realism settings the type doesn’t clog. Turn on “Letters clog with ink” under Realism → Fine-tune.' }));
    else if (!list.length) body.push(el('p', { class: 'rp-text', text: `The type on the ${name} is clean. Ink and paper dust pack into the letters as you type, and the ones with closed shapes, like e, a and o, fill in first.` }));
    else {
      body.push(el('p', { class: 'rp-text', text: `Ink and paper dust are packing into the type on the ${name}. These letters are filling in:` }));
      body.push(el('div', { class: 'clog-row' }, list.map((x) => this.clogSwatch(x))));
    }
    const brush = el('button', { class: 'btn primary', type: 'button', disabled: !list.length || null, onclick: () => this.brushType() }, 'Brush the type');
    this.brushCard.replaceChildren(el('div', { class: 'tray-head' }, el('h2', { text: 'Type brush' }), close), ...body, el('div', { class: 'rp-actions' }, brush));
  }

  /** A letter as it prints now, on a scrap of paper, with how full it is. */
  clogSwatch({ ch, lv }) {
    const app = this.app, S = app.state, ink = app.ink;
    const m = S.m, cpi = S.pitch[m] || machineById(m).pitchCpi;
    const R = 8, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const CW = 44, CH = 52;
    const cv = el('canvas', { 'aria-hidden': 'true' });
    cv.width = CW * dpr; cv.height = CH * dpr;
    cv.style.width = `${CW}px`; cv.style.height = `${CH}px`;
    const g = cv.getContext('2d');
    g.fillStyle = '#f3ede2';
    g.fillRect(0, 0, cv.width, cv.height);
    const color = S.spool[m] || 'black';
    const sp = ink.sprite({ m, cpi, ch, color, variant: 0, imp: 0.8, bleedMul: 1, carbon: false, R, w: 0 });
    const gl = ink.glyph(m, cpi, ch, R, 0, 0);
    // Framed on the letter itself: its cell, from the top of the capitals to below the baseline.
    const k = (CW * dpr * 0.78) / (gl.pitch * R);
    const w = sp.canvas.width * k, h = sp.canvas.height * k;
    const x = cv.width / 2 - (sp.ox + (gl.pitch * R) / 2) * k, y = cv.height * 0.72 - sp.oy * k;
    g.globalCompositeOperation = 'multiply';
    g.drawImage(sp.canvas, x, y, w, h);
    const cs = ink.clogSprite(sp, gl, lv, color);
    if (cs) g.drawImage(cs, x, y, w, h);
    return el('figure', { class: 'clog-swatch' }, cv, el('figcaption', { text: `${Math.round((lv / 0.9) * 100)} %` }));
  }

  brushType() {
    const app = this.app;
    if (app.replay.open) return;
    app.append({ t: app.docT(), k: 'clean' });
    app.audio.ensure();
    // A few stiff strokes across the type basket.
    const s = app.audio.scribble('brush');
    if (s) {
      let i = 0;
      const tick = () => { s.move(i % 2 ? 0.2 : 1.6); if (++i < 7) setTimeout(tick, 110); else s.end(); };
      tick();
    }
    app.ui.toast('Type brushed clean');
    this.renderBrush();
    this.sync();
  }
}
