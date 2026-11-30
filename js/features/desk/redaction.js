// Rubber stamps, the black marker and redaction tape.
// Mixed into Props (js/features/props.js): `this` is the Props instance.

import { clamp } from '../../util.js';
import { fontSizeFor } from '../../profiles.js';
import { stampPreview } from '../../render/marks.js';
import { r1, resolveLines, seed } from './shared.js';
import { shadowOffset } from '../../render/light.js';

export const RedactionTools = {
  // ── stamps ──────────────────────────────────────────────────────────
  rollStamp() { this.nextStamp = { a: Math.round((Math.random() - 0.5) * 0.15 * 1000) / 1000, seed: seed() }; },

  pressStamp(p) {
    const sp = this.stampSpec;
    this.mark({ k: 'stamp', st: sp.st, lines: resolveLines(sp.lines), c: sp.c, x: r1(p.x), y: r1(p.y), a: this.nextStamp.a, sz: sp.sz ?? 1, seed: this.nextStamp.seed });
    this.app.audio.stamp();
    this.rollStamp();
    this.pressAt = performance.now();
    this.draw();
    this.tick();
  },

  // ── redaction ───────────────────────────────────────────────────────
  startRedact(e, p) {
    this.redact = { id: e.pointerId, tool: this.held, a: p, b: p, lx: e.clientX, ly: e.clientY, lt: performance.now(),
      sound: this.held === 'marker' ? this.app.audio.scribble('marker') : null };
    this.redact.bars = this.redactBars(p, p);
    this.capture(e);
    this.draw();
  },

  moveRedact(x, y, now) {
    const R = this.redact, pg = this.app.state.pages[this.app.state.page];
    const q = this.app.camera.screenToPage(x, y);
    R.b = { x: clamp(q.x, 0, pg.w), y: clamp(q.y, 0, pg.h) };
    if (R.aim) R.a = R.b; // a finger still aiming: the word at the ring
    R.bars = this.redactBars(R.a, R.b);
    if (!R.aim) R.sound?.move(Math.hypot(x - R.lx, y - R.ly) / Math.max(1, now - R.lt));
    R.lx = x; R.ly = y; R.lt = now;
    this.ptr = { x, y };
    this.draw();
  },

  endRedact(cancelled) {
    const R = this.redact;
    this.redact = null;
    R.sound?.end();
    if (!cancelled && R.bars.length) {
      this.mark({ k: 'redact', st: R.tool, r: R.bars.flat().map(r1), seed: seed() });
      if (R.tool === 'tape') this.app.audio.tape();
      // The exemption code, in the right margin beside the first bar.
      const code = this.app.prefs.stamps?.code;
      if (code && code !== 'none') {
        const S = this.app.state, pg = S.pages[S.page];
        const right = pg.w - S.cfg.margins.r * (72 / 25.4);
        const [, y0, x1, y1] = R.bars[0];
        const x = Math.min(pg.w - 24, Math.max(right + 26, x1 + 26)), y = (y0 + y1) / 2;
        // One code per line is enough: skip it if that line already has one.
        const has = pg.marks.some((m) => m.k === 'sp' && m.st === 'plain' && m.lines[0] === code && Math.abs(m.y - y) < 6);
        if (!has) this.mark({ k: 'stamp', st: 'plain', lines: [code], c: 'black', x: r1(x), y: r1(y), a: 0, sz: 0.42, seed: seed() });
      }
    }
    this.draw();
  },

  /** Something new on the paper while the loupe is over it. */
  refreshLoupe() { if (this.held === 'loupe') this.renderLoupe(); },

  /** Bars covering what lies between two points: snapped to the typed letters, line by line like a text selection. A click covers one word. */
  redactBars(a, b) {
    const S = this.app.state, pg = S.pages[S.page];
    const strikes = pg.marks.filter((m) => m.k === 's');
    const lines = [...new Set(strikes.map((m) => m.y))].sort((u, v) => u - v);
    const lineOf = (y) => {
      let best = null, bd = Infinity;
      for (const ly of lines) { const d = Math.abs(y - (ly - 3.5)); if (d < bd) { bd = d; best = ly; } }
      return bd <= 9 ? best : null;
    };
    const cellsOn = (ly) => strikes.filter((m) => m.y === ly)
      .map((m) => ({ x0: m.x, x1: m.x + (m.w || 72 / (m.cpi || 10)), fs: fontSizeFor(m.m, m.cpi || 10) }))
      .sort((u, v) => u.x0 - v.x0);
    const bar = (ly, cs, xa, xb) => {
      const hit = cs.filter((c) => c.x1 > xa && c.x0 < xb);
      if (!hit.length) return null;
      const fs = Math.max(...hit.map((c) => c.fs));
      return [hit[0].x0 - 1.2, ly - fs * 0.8, hit[hit.length - 1].x1 + 1.2, ly + fs * 0.27];
    };
    let la = lineOf(a.y), lb = lineOf(b.y);
    if (la == null && lb == null) {
      // Nothing typed there: a plain bar where you dragged.
      if (Math.abs(b.x - a.x) < 3) return [];
      return [[Math.min(a.x, b.x), a.y - 8, Math.max(a.x, b.x), a.y + 4]];
    }
    if (la == null) la = lb;
    if (lb == null) lb = la;
    const [p, q] = la < lb || (la === lb && a.x <= b.x) ? [a, b] : [b, a];
    const [l1, l2] = la <= lb ? [la, lb] : [lb, la];
    if (l1 === l2) {
      const cs = cellsOn(l1);
      let xa = p.x, xb = q.x;
      if (xb - xa < 1.5) {
        // A click: the whole word under it (letters with no space between them).
        const i = cs.findIndex((c) => xa >= c.x0 - 0.5 && xa < c.x1 + 0.5);
        if (i < 0) return [];
        let s = i, e = i;
        while (s > 0 && cs[s].x0 - cs[s - 1].x1 < 1) s--;
        while (e < cs.length - 1 && cs[e + 1].x0 - cs[e].x1 < 1) e++;
        xa = cs[s].x0 + 0.1; xb = cs[e].x1 - 0.1;
      }
      const r = bar(l1, cs, xa, xb);
      return r ? [r] : [];
    }
    const out = [];
    for (const ly of lines) {
      if (ly < l1 || ly > l2) continue;
      const r = bar(ly, cellsOn(ly), ly === l1 ? p.x : -Infinity, ly === l2 ? q.x : Infinity);
      if (r) out.push(r);
    }
    return out;
  },

  drawRedactPreview(c, R) {
    const cam = this.app.camera;
    c.save();
    // Still aiming with a finger: a light tint, so you can read the word you're about to cover.
    c.fillStyle = R.aim ? 'rgba(16,17,22,0.22)' : R.tool === 'tape' ? 'rgba(14,14,16,0.96)' : 'rgba(16,17,22,0.86)';
    c.strokeStyle = 'rgba(16,17,22,0.75)';
    c.lineWidth = 1.5;
    for (const [x0, y0, x1, y1] of R.bars) {
      const a = cam.pageToScreen(x0, y0), b = cam.pageToScreen(x1, y1);
      c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      if (R.aim) c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    }
    c.restore();
  },

  /** The stamp in your hand: a faint image of exactly what will print, tilted as it will land. */
  drawHeldStamp(c, now) {
    if (!this.ptr || !this.stampSpec) return;
    const k = this.app.camera.k;
    const since = now - this.pressAt;
    const fade = since < 200 ? since / 200 : 1;
    if (fade <= 0) return;
    const pv = stampPreview({ ...this.stampSpec, lines: resolveLines(this.stampSpec.lines), seed: this.nextStamp.seed }, Math.min(6, k * this.dpr));
    const w = pv.W * k, h = pv.H * k;
    this.stampH = Math.max(w, h); // how far above a finger it rides
    c.save();
    c.translate(this.ptr.x, this.ptr.y);
    c.rotate(this.nextStamp.a);
    c.shadowColor = 'rgba(20,12,6,0.35)';
    c.shadowBlur = 10 * (this.s || 1);
    const sd = shadowOffset(10.8 * (this.s || 1));
    c.shadowOffsetX = sd.x; c.shadowOffsetY = sd.y;
    c.globalAlpha = 0.5 * fade;
    c.drawImage(pv.canvas, -w / 2, -h / 2, w, h);
    c.restore();
  },
};
