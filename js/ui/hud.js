// Heads-up bits around the paper: hints, the back-to-carriage pill, the
// "Not saved" badge, bell glow, page-end prompt, fluid sheen, caret, marker,
// and the off-screen ARIA text mirror.

import { el, debounce } from '../util.js';
import { pitchOf, baselineY, rightCol, bottomLimit, docText, pageText, MM, FLUID_DRY_MS, BRUSH_DRY_MS } from '../model.js';
import { fontSizeFor, machineById } from '../profiles.js';

export class Hud {
  constructor(app) {
    this.app = app;
    const $ = (s) => document.querySelector(s);
    this.sheet = $('#sheet');
    this.curve = $('#sheet .curve');
    this.bellEl = $('#sheet .bellglow');
    this.sheens = $('#sheet .sheens');
    this.caret = $('#sheet .caret');
    this.platen = $('#sheet .platen');
    this.pageEnd = $('#sheet .page-end');
    this.marker = $('#marker');
    this.hintEl = $('#hint');
    this.pill = $('#pill');
    this.badge = $('#badge');
    this.liveLine = $('#a11y-line');
    this.livePage = $('#a11y-page');
    this.hintKey = null;
    this.hintTimer = 0;
    this.pill.addEventListener('click', () => { app.ensureCarriageView(); app.input.focus(); });
    this.updateA11y = debounce(() => this._a11y(), 350);
  }

  hint(text, key = 'hint', ms = 3800) {
    this.hintKey = key;
    this.hintEl.textContent = text;
    this.hintEl.classList.add('show');
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => this.clearHint(), ms);
  }

  clearHint(key) {
    if (key && key !== this.hintKey) return;
    this.hintEl.classList.remove('show');
    this.hintKey = null;
  }

  setPill(show, text = 'Back to carriage') {
    this.pill.textContent = text;
    this.pill.hidden = !show;
  }

  setBadge(text) {
    this.badge.textContent = text || '';
    this.badge.hidden = !text;
  }

  /** Position the sheet-relative overlays for the current carriage. */
  layout() {
    const app = this.app;
    const S = app.state;
    if (!S || S.page < 0) return;
    const k = app.camera.k;
    const onCurrent = app.viewPage === S.page && !app.viewCarbon;
    const pitch = pitchOf(S);
    const y = baselineY(S);
    const fs = fontSizeFor(S.m, Math.round(72 / pitch));
    this.curve.style.display = onCurrent ? '' : 'none';
    this.curve.style.top = `${(y - fs * 1.6) * k}px`;
    this.curve.style.height = `${fs * 5 * k}px`;
    const T = app.toggles;
    this.caret.hidden = !(T.caret && onCurrent);
    if (!this.caret.hidden) {
      this.caret.style.left = `${S.x * k}px`;
      this.caret.style.top = `${(y + 2) * k}px`;
      this.caret.style.width = `${pitch * k}px`;
    }
    const pastEnd = onCurrent && y > bottomLimit(S) + 0.01 && !app.replay?.open;
    this.pageEnd.hidden = !pastEnd;
    if (pastEnd) this.pageEnd.style.top = `${(S.pages[S.page].h - 18) * k}px`;
    // Print-point marker: a tiny notch just above the strike point.
    this.marker.hidden = !(T.marker && onCurrent) || app.replay?.open;
    // Understrike machines: the print line is under the platen, out of sight.
    const blindPt = machineById(S.m).mechanics.blindPt;
    const blind = !!blindPt && T.blind !== false && onCurrent && !app.replay?.open;
    this.platen.hidden = !blind;
    if (blind) {
      this.platen.style.top = `${(y - blindPt) * k}px`;
      this.platen.style.height = `${(blindPt + 6) * k}px`;
    }
    app.lcd?.render();
    app.topbar?.refresh();
  }

  /** Called every frame (cheap): keep the marker on the type guide. */
  frame() {
    if (this.marker.hidden) return;
    const app = this.app;
    const p = app.camera.strikeScreen();
    const S = app.state;
    const fs = fontSizeFor(S.m, Math.round(72 / pitchOf(S)));
    const k = app.camera.k;
    this.marker.style.transform = `translate3d(${(p.x - 0.5).toFixed(1)}px, ${(p.y - fs * k * 1.15 - 7).toFixed(1)}px, 0)`;
  }

  bellGlow() {
    const app = this.app;
    const S = app.state;
    const k = app.camera.k;
    const x = rightCol(S) * pitchOf(S);
    this.bellEl.style.left = `${x * k}px`;
    this.bellEl.style.top = `${(baselineY(S) - 14) * k}px`;
    this.bellEl.style.height = `${18 * k}px`;
    this.bellEl.classList.remove('ring');
    void this.bellEl.offsetWidth;
    this.bellEl.classList.add('ring');
  }

  flashMargin() { this.bellGlow(); }

  sheen(mk) {
    if (this.app.reducedMotion) return;
    const k = this.app.camera.k;
    const s = el('div', { class: 'sheen' });
    s.style.left = `${(mk.x0 - 0.8) * k}px`;
    s.style.top = `${(mk.y - 11) * k}px`;
    s.style.width = `${(mk.x1 - mk.x0 + 1.6) * k}px`;
    s.style.height = `${14.5 * k}px`;
    const ms = mk.brush ? BRUSH_DRY_MS : FLUID_DRY_MS;
    s.style.animationDuration = `${ms}ms`;
    this.sheens.append(s);
    setTimeout(() => s.remove(), ms + 50);
  }

  clearSheens() { this.sheens.replaceChildren(); }

  _a11y() {
    const app = this.app;
    const S = app.state;
    if (!S || S.page < 0) return;
    const pg = S.pages[S.page];
    const text = pageText(pg, S.cfg.margins.l * MM);
    const y = baselineY(S);
    // Current line: the visible characters on the carriage's line.
    const lines = text.split('\n');
    let cur = '';
    const lineMarks = pg.marks.filter((m) => m.k === 's' && Math.abs(m.y - y) < 0.01);
    if (lineMarks.length) {
      const single = pageText({ ...pg, marks: pg.marks.filter((m) => Math.abs(m.y - y) < 0.01) }, S.cfg.margins.l * MM);
      cur = single.trim();
    }
    this.liveLine.textContent = cur ? `Line: ${cur}` : '';
    this.livePage.textContent = `Sheet ${S.page + 1} of ${S.pages.length}. ${lines.length ? text : 'Blank.'}`;
    void docText;
  }
}
