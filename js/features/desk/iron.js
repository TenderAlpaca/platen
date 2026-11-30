// The iron: pressed on a creased sheet and run over it, or a pass of its own on a click.
// Mixed into Props (js/features/props.js): `this` is the Props instance.

import { clamp } from '../../util.js';
import { canIron } from '../../render/fold.js';
import { TAU } from './shared.js';
import { shadowOffset } from '../../render/light.js';

export const IronTool = {
  // ── the iron ────────────────────────────────────────────────────────
  /** Pressed on a sheet: run it about, or let go at once and it does a pass by itself. */
  startIron(e) {
    const app = this.app;
    const pg = app.state.pages[app.viewPage];
    if (!pg || !canIron(pg)) { app.ui.hint('Nothing to iron out: this sheet is flat.', 'props', 2400); return; }
    this.ironing = { id: e.pointerId, lx: e.clientX, ly: e.clientY, dist: 0, page: app.viewPage, t0: performance.now() };
    this.puffs = [];
    this.capture(e);
    app.audio.hiss(1200);
    this.draw();
    this.tick();
  },

  moveIron(x, y, now) {
    const I = this.ironing;
    const step = Math.hypot(x - I.lx, y - I.ly);
    I.dist += step;
    I.lx = x; I.ly = y;
    this.ptr = { x, y };
    if (step > 2 && this.puffs.length < 24 && Math.random() < 0.3) this.puffs.push({ x, y, t: now, dx: (Math.random() - 0.5) * 20 });
    this.drawSoon();
    if (I.dist > 1400 * (this.s || 1)) this.commitIron(); // a good long run: that's a pass
  },

  /** At most one redraw a frame while the iron is dragged (pointer events can outrun the screen). */
  drawSoon() {
    if (this.drawQueued) return;
    this.drawQueued = true;
    requestAnimationFrame((t) => { this.drawQueued = false; this.draw(t); });
  },

  endIron(cancelled) {
    const I = this.ironing;
    if (!I) return;
    if (cancelled) { this.ironing = null; this.draw(); return; }
    if (I.dist < 160 * (this.s || 1) && !this.app.reducedMotion) { this.autoIron(I); return; }
    if (I.dist >= 160 * (this.s || 1)) this.commitIron();
    this.ironing = null;
    this.draw();
  },

  /** A click: the iron does a run up and down the sheet on its own. */
  autoIron(I) {
    const app = this.app, cam = app.camera, pg = app.state.pages[I.page];
    const a = cam.pageToScreen(pg.w * 0.18, pg.h * 0.12), b = cam.pageToScreen(pg.w * 0.82, pg.h * 0.88);
    const x0 = clamp(a.x, 40, innerWidth - 40), x1 = clamp(b.x, 40, innerWidth - 40);
    const y0 = clamp(a.y, 70, innerHeight - 60), y1 = clamp(b.y, 70, innerHeight - 60);
    const start = performance.now(), ms = 1100, from = { ...this.ptr };
    app.audio.hiss(ms + 200);
    const run = (now) => {
      if (this.ironing !== I) return;
      const t = Math.min(1, (now - start) / ms);
      // Back and forth across, working down the sheet.
      const zig = (Math.sin(t * Math.PI * 5 - Math.PI / 2) + 1) / 2;
      const x = x0 + (x1 - x0) * zig, y = y0 + (y1 - y0) * t;
      const k = Math.min(1, t * 6);
      this.ptr = { x: from.x + (x - from.x) * k, y: from.y + (y - from.y) * k };
      if (Math.random() < 0.3) this.puffs.push({ x: this.ptr.x, y: this.ptr.y, t: now, dx: (Math.random() - 0.5) * 20 });
      this.draw(now);
      if (t < 1) requestAnimationFrame(run);
      else { this.commitIron(); this.ironing = null; this.ptr = from; this.draw(); }
    };
    requestAnimationFrame(run);
  },

  commitIron() {
    const I = this.ironing, app = this.app;
    if (!I || I.done) return;
    I.done = true;
    app.append({ t: app.docT(), k: 'iron', page: I.page });
    const pg = app.state.pages[I.page];
    const n = pg.marks.filter((m) => m.k === 'ir').length;
    app.ui.hint(n === 1 ? 'Ironed. Another pass flattens it more.' : n < 4 ? 'Flatter still.' : 'As flat as it will go: the creases stay.', 'props', 2200);
  },

  /** A 1950s steam iron seen from above: chrome sole, cream body, black handle, its point leading. */
  drawIron(c, x, y, pressing, now) {
    const s = this.s || 1, L = 124 * s, W = 72 * s;
    const lift = pressing ? 2 : 10;
    c.save();
    // Steam left behind as it moves.
    for (const p of this.puffs || []) {
      if (now - p.t >= 700) continue;
      const age = (now - p.t) / 700;
      c.fillStyle = `rgba(250,250,247,${(0.28 * (1 - age)).toFixed(3)})`;
      c.beginPath(); c.arc(p.x + p.dx * age, p.y - 26 * s * age, (6 + 16 * age) * s, 0, TAU); c.fill();
    }
    c.translate(x, y);
    c.rotate(-0.32);
    const sole = () => {
      c.beginPath();
      c.moveTo(0, -L * 0.55);
      c.bezierCurveTo(W * 0.34, -L * 0.32, W * 0.5, L * 0.05, W * 0.5, L * 0.36);
      c.quadraticCurveTo(W * 0.5, L * 0.45, W * 0.38, L * 0.45);
      c.lineTo(-W * 0.38, L * 0.45);
      c.quadraticCurveTo(-W * 0.5, L * 0.45, -W * 0.5, L * 0.36);
      c.bezierCurveTo(-W * 0.5, L * 0.05, -W * 0.34, -L * 0.32, 0, -L * 0.55);
      c.closePath();
    };
    c.save();
    const sd = shadowOffset(lift * 1.22);
    c.translate(sd.x * s, sd.y * s);
    c.shadowColor = 'rgba(18,10,4,0.45)'; c.shadowBlur = (pressing ? 6 : 14) * s;
    c.fillStyle = 'rgba(18,10,4,0.3)';
    sole(); c.fill();
    c.restore();
    // The chrome sole plate's rim.
    const g = c.createLinearGradient(-W / 2, -L / 2, W / 2, L / 2);
    g.addColorStop(0, '#f4f4f2'); g.addColorStop(0.45, '#9da1a6'); g.addColorStop(0.55, '#d7d9dc'); g.addColorStop(1, '#6d7176');
    c.fillStyle = g; sole(); c.fill();
    // The enamelled body, a little smaller.
    c.save(); c.scale(0.84, 0.86); c.translate(0, -L * 0.02);
    const b = c.createRadialGradient(-W * 0.12, -L * 0.15, 2, 0, 0, L * 0.55);
    b.addColorStop(0, '#f6ecd6'); b.addColorStop(0.7, '#dccaa4'); b.addColorStop(1, '#b9a47c');
    c.fillStyle = b; sole(); c.fill();
    c.restore();
    // The handle: a black loop along the middle.
    c.lineCap = 'round';
    c.strokeStyle = '#1d1a17'; c.lineWidth = 9 * s;
    c.beginPath(); c.moveTo(0, -L * 0.24); c.lineTo(0, L * 0.3); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.22)'; c.lineWidth = 2 * s;
    c.beginPath(); c.moveTo(-2 * s, -L * 0.2); c.lineTo(-2 * s, L * 0.26); c.stroke();
    // The heat dial at the back.
    c.fillStyle = '#8f2a22';
    c.beginPath(); c.arc(0, L * 0.36, 4.5 * s, 0, TAU); c.fill();
    c.restore();
  },
};
