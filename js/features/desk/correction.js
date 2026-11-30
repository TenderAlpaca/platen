// Correction fluid brushed on, and the typewriter eraser through its shield.
// Mixed into Props (js/features/props.js): `this` is the Props instance.

import { clamp } from '../../util.js';
import { pitchOf, HALF_PT } from '../../model.js';
import { TAU, r1, seed } from './shared.js';
import { shadowOffset } from '../../render/light.js';

export const CorrectionTools = {
  // ── correction fluid and the eraser ───────────────────────────────
  startPaint(e, p) {
    const tool = this.held;
    this.paint = { id: e.pointerId, tool, a: p, b: p, lx: e.clientX, ly: e.clientY, lt: performance.now(),
      sound: tool === 'eraser' ? this.app.audio.scribble('eraser') : null };
    this.paint.spans = this.cellSpans(p, p);
    this.capture(e);
    this.draw();
  },

  movePaint(x, y, now) {
    const P = this.paint, pg = this.app.state.pages[this.app.state.page];
    const q = this.app.camera.screenToPage(x, y);
    P.b = { x: clamp(q.x, 0, pg.w), y: clamp(q.y, 0, pg.h) };
    if (P.aim) P.a = P.b; // a finger still aiming: the letter at the ring
    P.spans = this.cellSpans(P.a, P.b);
    if (!P.aim) P.sound?.move(Math.hypot(x - P.lx, y - P.ly) / Math.max(1, now - P.lt));
    P.lx = x; P.ly = y; P.lt = now;
    this.ptr = { x, y };
    this.draw();
  },

  endPaint(cancelled) {
    const P = this.paint;
    this.paint = null;
    if (P.sound) {
      // A click still gets a quick rub back and forth.
      P.sound.move(1.2);
      setTimeout(() => P.sound.end(), 160);
    }
    if (!cancelled && P.spans.length) {
      this.mark({ k: P.tool === 'fluid' ? 'fluid' : 'erase', r: P.spans.flat().map(r1), seed: seed() });
      if (P.tool === 'fluid') this.app.audio.fluid();
    }
    this.draw();
  },

  /**
   * Letter cells between two points, as [x0, x1, baseline] per line. On typed lines they snap to the
   * letters (a click takes one); on blank paper, to the machine's character grid on the nearest line.
   */
  cellSpans(a, b) {
    const S = this.app.state, pg = S.pages[S.page];
    const strikes = pg.marks.filter((m) => m.k === 's');
    const lines = [...new Set(strikes.map((m) => m.y))].sort((u, v) => u - v);
    const lineOf = (y) => {
      let best = null, bd = Infinity;
      for (const ly of lines) { const d = Math.abs(y - (ly - 3.5)); if (d < bd) { bd = d; best = ly; } }
      return bd <= 7 ? best : null;
    };
    const snapLine = (y) => pg.y0 + Math.round((y + 3.5 - pg.y0) / HALF_PT) * HALF_PT;
    const p = pitchOf(S);
    const cellsOn = (ly) => strikes.filter((m) => m.y === ly).map((m) => ({ x0: m.x, x1: m.x + (m.w || 72 / (m.cpi || 10)) })).sort((u, v) => u.x0 - v.x0);
    const span = (ly, xa, xb, click) => {
      const cs = cellsOn(ly);
      if (click) {
        const c = cs.find((u) => xa >= u.x0 - 0.3 && xa < u.x1 + 0.3);
        if (c) return [c.x0, c.x1, ly];
        const g = Math.floor(xa / p) * p;
        return [g, g + p, ly];
      }
      const hit = cs.filter((u) => u.x1 > xa && u.x0 < xb);
      if (hit.length) return [hit[0].x0, hit[hit.length - 1].x1, ly];
      return [Math.floor(xa / p) * p, Math.ceil(xb / p) * p, ly];
    };
    let la = lineOf(a.y) ?? snapLine(a.y), lb = lineOf(b.y) ?? snapLine(b.y);
    const [pa, pb] = la < lb || (la === lb && a.x <= b.x) ? [a, b] : [b, a];
    const [l1, l2] = la <= lb ? [la, lb] : [lb, la];
    if (Math.abs(l1 - l2) < 0.01) return [span(l1, pa.x, pb.x, Math.hypot(b.x - a.x, b.y - a.y) < 1.5)];
    // Across lines: the typed lines in between, like selecting text.
    const out = [];
    const rows = [...new Set([l1, ...lines.filter((ly) => ly > l1 && ly < l2), l2])];
    for (const ly of rows) {
      const cs = cellsOn(ly);
      if (!cs.length && ly !== l1 && ly !== l2) continue;
      const xa = ly === l1 ? pa.x : cs.length ? cs[0].x0 : pa.x;
      const xb = ly === l2 ? pb.x : cs.length ? cs[cs.length - 1].x1 : pb.x;
      if (xb - xa > 0.5) out.push(span(ly, xa, xb, false));
    }
    return out;
  },

  drawPaintPreview(c, P) {
    const cam = this.app.camera;
    c.save();
    for (const [x0, x1, y] of P.spans) {
      const a = cam.pageToScreen(x0 - 0.5, y - 10.4), b = cam.pageToScreen(x1 + 0.5, y + 3.2);
      if (P.aim) {
        // Still aiming with a finger: outline the letters it would take.
        c.fillStyle = 'rgba(252,251,246,0.3)';
        c.strokeStyle = 'rgba(40,34,28,0.7)';
        c.lineWidth = 1.5;
        c.beginPath(); c.roundRect(a.x, a.y, b.x - a.x, b.y - a.y, 3); c.fill(); c.stroke();
      } else if (P.tool === 'fluid') {
        c.fillStyle = 'rgba(252,251,246,0.93)';
        c.beginPath(); c.roundRect(a.x, a.y, b.x - a.x, b.y - a.y, (b.y - a.y) * 0.4); c.fill();
      } else {
        c.fillStyle = 'rgba(236,231,220,0.55)';
        c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      }
    }
    c.restore();
  },

  /**
   * The erasing shield: a thin steel card with slots, held flat on the paper so only the letter in the
   * slot gets rubbed. The round typewriter eraser sits on it, its brush up.
   */
  drawShield(c, x, y, rubbing) {
    const cam = this.app.camera, k = cam.k, s = this.s || 1;
    const S = this.app.state;
    const cell = pitchOf(S) * k, lineH = 13.6 * k;
    const sw = Math.max(cell * 9, 120 * s), sh = Math.max(lineH * 3.4, 60 * s);
    c.save();
    c.translate(x, y);
    c.rotate(-0.04);
    // Shadow, then the steel.
    c.shadowColor = 'rgba(14,8,2,0.45)'; c.shadowBlur = 8 * s; { const sd = shadowOffset(5.8 * s); c.shadowOffsetX = sd.x; c.shadowOffsetY = sd.y; }
    const card = new Path2D();
    card.roundRect(-sw * 0.5, -sh * 0.55, sw, sh, 6 * s);
    // The slot sits right under the pointer: one letter wide, one line tall.
    const slot = new Path2D();
    slot.roundRect(-cell * 0.55, -lineH * 0.78, cell * 1.1, lineH, Math.min(3, cell * 0.2));
    // A few other slot shapes along the card, as on the real thing.
    const extra = [[-sw * 0.36, -sh * 0.32, cell * 2.2, lineH * 0.55], [sw * 0.2, -sh * 0.36, cell * 3.2, lineH * 0.35], [sw * 0.24, sh * 0.12, cell * 0.7, lineH * 0.7], [-sw * 0.34, sh * 0.14, cell * 1.6, lineH * 0.3]];
    for (const [ex, ey, ew, eh] of extra) slot.roundRect(ex, ey, ew, eh, Math.min(eh / 2, 3));
    const steel = c.createLinearGradient(-sw / 2, -sh / 2, sw / 2, sh / 2);
    steel.addColorStop(0, '#d9dbde'); steel.addColorStop(0.4, '#f2f3f4'); steel.addColorStop(0.55, '#b9bcc1'); steel.addColorStop(1, '#e4e6e8');
    c.fillStyle = steel;
    const both = new Path2D(); both.addPath(card); both.addPath(slot);
    c.fill(both, 'evenodd');
    c.shadowColor = 'transparent';
    c.strokeStyle = 'rgba(70,74,80,0.55)'; c.lineWidth = 1;
    c.stroke(card); c.stroke(slot);
    // The eraser: a pink rubber wheel in a metal collar, its brush pointing up and away.
    const er = 15 * s, ex = sw * 0.06 + er * 0.4, ey = -lineH * 0.2 - (rubbing ? 0 : 4 * s);
    c.save();
    c.translate(ex, ey);
    c.rotate(-0.7);
    c.shadowColor = 'rgba(14,8,2,0.4)'; c.shadowBlur = 6 * s; { const sd = shadowOffset(5 * s); c.shadowOffsetX = sd.x; c.shadowOffsetY = sd.y; }
    c.fillStyle = '#2a2a2e';
    c.fillRect(er * 0.5, -er * 0.16, er * 3.4, er * 0.32);
    c.shadowColor = 'transparent';
    c.strokeStyle = '#1b1b1d'; c.lineWidth = 1.1 * s; c.lineCap = 'round';
    for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(er * 3.8, i * er * 0.06); c.lineTo(er * 4.7, i * er * 0.16); c.stroke(); }
    const rub = c.createRadialGradient(-er * 0.3, -er * 0.3, er * 0.1, 0, 0, er);
    rub.addColorStop(0, '#f2a0a0'); rub.addColorStop(1, '#c86f74');
    c.fillStyle = rub;
    c.beginPath(); c.ellipse(0, 0, er, er * 0.42, 0, 0, TAU); c.fill();
    c.fillStyle = '#9a9ca2';
    c.beginPath(); c.ellipse(er * 0.45, 0, er * 0.18, er * 0.46, 0, 0, TAU); c.fill();
    c.restore();
    c.restore();
  },
};
