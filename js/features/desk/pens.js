// The pencil and the fountain pen: strokes on the paper, and how the held tools are drawn.
// Mixed into Props (js/features/props.js): `this` is the Props instance.

import { clamp } from '../../util.js';
import { TAU, r1, seed } from './shared.js';
import { SIDE_PT } from '../../render/ink.js';

export const PenTools = {
  // ── lines ───────────────────────────────────────────────────────────
  startStroke(e) {
    const p = this.pagePoint(e.clientX, e.clientY);
    const now = performance.now();
    // The pencil on its side shades instead of drawing a line (and makes rubbings).
    const tool = this.held === 'pencil' && this.side ? 'side' : this.held;
    this.stroke = { id: e.pointerId, tool, pts: [r1(p.x), r1(p.y)], lt: now, lx: e.clientX, ly: e.clientY, still: now, blot: null, sound: this.app.audio.scribble(tool) };
    this.ptr = { x: e.clientX, y: e.clientY };
    this.capture(e);
    this.draw();
    this.tick();
  },

  extend(x, y, now) {
    const s = this.stroke;
    const pg = this.app.state.pages[this.app.state.page];
    this.ptr = { x, y };
    const q = this.app.camera.screenToPage(x, y);
    const px = r1(clamp(q.x, 0, pg.w)), py = r1(clamp(q.y, 0, pg.h));
    const n = s.pts.length;
    const d = Math.hypot(px - s.pts[n - 2], py - s.pts[n - 1]);
    if (d >= 0.6) {
      if (s.blot) this.commitBlot();
      s.pts.push(px, py);
      s.still = now;
      s.sound?.move(Math.hypot(x - s.lx, y - s.ly) / Math.max(1, now - s.lt));
      // Very long lines are saved in pieces.
      if (s.pts.length >= 3000) {
        this.mark({ k: 'draw', tool: s.tool, pts: s.pts });
        s.pts = [px, py];
      }
    } else s.sound?.move(0);
    s.lt = now; s.lx = x; s.ly = y;
    this.draw();
  },

  commitBlot() {
    const b = this.stroke.blot;
    this.stroke.blot = null;
    if (b && b.r > 0.9) this.mark({ k: 'stain', s: 'blot', x: b.x, y: b.y, r: r1(b.r), a: 0, v: 1, seed: seed() });
  },

  endStroke(cancelled) {
    const s = this.stroke;
    this.stroke = null;
    s.sound?.end();
    if (!cancelled) {
      if (s.blot) { this.stroke = s; this.commitBlot(); this.stroke = null; }
      this.mark({ k: 'draw', tool: s.tool, pts: s.pts });
    }
    this.draw();
  },

  drawPreview(c, st) {
    const cam = this.app.camera, k = cam.k, p = st.pts;
    c.save();
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = st.tool === 'pen' ? 'rgba(22,34,84,0.88)' : st.tool === 'side' ? 'rgba(58,58,64,0.3)' : 'rgba(60,60,66,0.55)';
    c.lineWidth = (st.tool === 'pen' ? 1.05 : st.tool === 'side' ? SIDE_PT : 0.8) * k;
    c.beginPath();
    for (let i = 0; i < p.length; i += 2) {
      const q = cam.pageToScreen(p[i], p[i + 1]);
      i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y);
    }
    if (p.length === 2) { const q = cam.pageToScreen(p[0], p[1]); c.lineTo(q.x + 0.01, q.y); }
    c.stroke();
    if (st.blot) {
      const q = cam.pageToScreen(st.blot.x, st.blot.y);
      c.fillStyle = 'rgba(22,34,84,0.78)';
      c.beginPath(); c.arc(q.x, q.y, st.blot.r * k, 0, TAU); c.fill();
    }
    c.restore();
  },

  // ── pencil and pen, seen from above (local frame: end at −len/2, tip at +len/2) ──
  pencilShape(c, L, W) {
    const h = W / 2, x0 = -L / 2;
    const e1 = x0 + L * 0.075, f1 = e1 + L * 0.07, b1 = L / 2 - L * 0.15, g1 = L / 2 - L * 0.045, x1 = L / 2;
    const vg = (stops) => { const g = c.createLinearGradient(0, -h, 0, h); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; };
    // Eraser.
    c.fillStyle = vg([[0, '#f2aaa4'], [0.5, '#df8a86'], [1, '#b8605f']]);
    c.beginPath(); c.roundRect(x0, -h * 0.9, e1 - x0 + 2, h * 1.8, [h * 0.6, 0, 0, h * 0.6]); c.fill();
    // Wood and graphite.
    c.fillStyle = vg([[0, '#f0d2a6'], [0.5, '#e2bd8a'], [1, '#c99d66']]);
    c.beginPath(); c.moveTo(b1 - 1, -h); c.lineTo(g1, -h * 0.3); c.lineTo(g1, h * 0.3); c.lineTo(b1 - 1, h); c.closePath(); c.fill();
    c.fillStyle = '#38383b';
    c.beginPath(); c.moveTo(g1, -h * 0.3); c.lineTo(x1, 0); c.lineTo(g1, h * 0.3); c.closePath(); c.fill();
    // Painted body: three facets, the paint ending in scallops on the wood.
    const facets = [[-h, h * 0.66, '#f7d24e'], [-h * 0.34, h * 0.68, '#e8b321'], [h * 0.34, h * 0.66, '#c48d0e']];
    for (const [y, hh, col] of facets) {
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(f1, y); c.lineTo(b1, y);
      c.quadraticCurveTo(b1 + h * 0.9, y + hh / 2, b1, y + hh);
      c.lineTo(f1, y + hh); c.closePath(); c.fill();
    }
    c.strokeStyle = 'rgba(90,60,0,0.25)';
    c.lineWidth = 0.6;
    c.beginPath(); c.moveTo(f1, -h * 0.34); c.lineTo(b1, -h * 0.34); c.moveTo(f1, h * 0.34); c.lineTo(b1, h * 0.34); c.stroke();
    // Ferrule.
    c.fillStyle = vg([[0, '#e9e4d6'], [0.3, '#bdb6a8'], [0.5, '#f4f0e4'], [1, '#857f73']]);
    c.fillRect(e1, -h * 1.02, f1 - e1, h * 2.04);
    c.strokeStyle = 'rgba(70,64,54,0.45)';
    c.lineWidth = 0.7;
    for (let i = 1; i < 4; i++) { const x = e1 + ((f1 - e1) * i) / 4; c.beginPath(); c.moveTo(x, -h); c.lineTo(x, h); c.stroke(); }
  },

  /** A fat black felt-tip marker with a chisel tip and a white label. */
  /** The brush from a bottle of correction fluid: its cap is the handle, the bristles loaded white. */
  fluidShape(c, L, W) {
    const h = W / 2, x0 = -L / 2, x1 = L / 2;
    const capEnd = x0 + L * 0.42, stemEnd = x1 - L * 0.16;
    const vg = (hh, stops) => { const g = c.createLinearGradient(0, -hh, 0, hh); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; };
    // Bristles, dripping with fluid.
    c.fillStyle = vg(h * 0.7, [[0, '#ffffff'], [0.5, '#f3f1ea'], [1, '#cfcabd']]);
    c.beginPath();
    c.moveTo(stemEnd - 1, -h * 0.5);
    c.quadraticCurveTo(x1 - L * 0.03, -h * 0.55, x1, 0);
    c.quadraticCurveTo(x1 - L * 0.03, h * 0.55, stemEnd - 1, h * 0.5);
    c.closePath(); c.fill();
    // Wire stem.
    c.fillStyle = vg(h * 0.2, [[0, '#d9d9de'], [0.5, '#8b8b93'], [1, '#55555c']]);
    c.fillRect(capEnd - 1, -h * 0.16, stemEnd - capEnd + 1, h * 0.32);
    // The cap: ribbed white plastic with a coloured top.
    c.fillStyle = vg(h, [[0, '#f8f8f6'], [0.3, '#ffffff'], [0.7, '#d6d4cf'], [1, '#a8a59f']]);
    c.beginPath(); c.roundRect(x0 + L * 0.06, -h, capEnd - x0 - L * 0.06, h * 2, h * 0.25); c.fill();
    c.strokeStyle = 'rgba(120,116,108,0.35)';
    c.lineWidth = Math.max(0.6, W * 0.06);
    for (let i = 1; i < 6; i++) { const x = x0 + L * 0.06 + ((capEnd - x0 - L * 0.06) * i) / 6; c.beginPath(); c.moveTo(x, -h * 0.9); c.lineTo(x, h * 0.9); c.stroke(); }
    c.fillStyle = vg(h * 0.9, [[0, '#d23a2c'], [0.4, '#f0584a'], [1, '#8f1f16']]);
    c.beginPath(); c.roundRect(x0, -h * 0.9, L * 0.08, h * 1.8, [h * 0.4, 0, 0, h * 0.4]); c.fill();
  },

  markerShape(c, L, W) {
    const h = W / 2, x0 = -L / 2, bodyEnd = L / 2 - L * 0.2, collarEnd = L / 2 - L * 0.08, x1 = L / 2;
    const vg = (hh, stops) => { const g = c.createLinearGradient(0, -hh, 0, hh); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; };
    c.fillStyle = '#1a1a1c';
    c.beginPath(); c.moveTo(collarEnd - 1, -h * 0.4); c.lineTo(x1, -h * 0.12); c.lineTo(x1 - L * 0.012, h * 0.34); c.lineTo(collarEnd - 1, h * 0.4); c.closePath(); c.fill();
    c.fillStyle = vg(h * 0.62, [[0, '#9a9aa0'], [0.35, '#e8e8ec'], [1, '#6b6b72']]);
    c.beginPath(); c.roundRect(bodyEnd - 1, -h * 0.62, collarEnd - bodyEnd + 1, h * 1.24, [0, h * 0.3, h * 0.3, 0]); c.fill();
    c.fillStyle = vg(h, [[0, '#1b1b1e'], [0.25, '#4d4d54'], [0.4, '#232327'], [1, '#09090a']]);
    c.beginPath(); c.roundRect(x0, -h, bodyEnd - x0, h * 2, [h * 0.6, 0, 0, h * 0.6]); c.fill();
    c.fillStyle = vg(h * 0.8, [[0, '#f4f2ec'], [0.4, '#ffffff'], [1, '#cfccc4']]);
    c.fillRect(x0 + L * 0.3, -h * 0.82, L * 0.28, h * 1.64);
    c.fillStyle = '#1b1b1e';
    c.fillRect(x0 + L * 0.33, -h * 0.12, L * 0.22, h * 0.24);
  },

  penShape(c, L, W) {
    const h = W / 2, x0 = -L / 2;
    const capEnd = x0 + L * 0.4, barrelEnd = L / 2 - L * 0.2, secEnd = L / 2 - L * 0.09, x1 = L / 2;
    const vg = (hh, stops) => { const g = c.createLinearGradient(0, -hh, 0, hh); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; };
    const resin = (hh) => vg(hh, [[0, '#1a1a1d'], [0.22, '#55555c'], [0.36, '#2a2a2e'], [1, '#0b0b0d']]);
    const gold = (hh) => vg(hh, [[0, '#f5dc96'], [0.35, '#c99a3a'], [0.55, '#f8e7b0'], [1, '#9c6f22']]);
    // Nib.
    c.fillStyle = gold(h * 0.6);
    c.beginPath();
    c.moveTo(secEnd - 2, -h * 0.6);
    c.quadraticCurveTo(secEnd + (x1 - secEnd) * 0.55, -h * 0.55, x1, 0);
    c.quadraticCurveTo(secEnd + (x1 - secEnd) * 0.55, h * 0.55, secEnd - 2, h * 0.6);
    c.closePath(); c.fill();
    c.strokeStyle = 'rgba(60,40,10,0.7)';
    c.lineWidth = 0.7;
    c.beginPath(); c.moveTo(x1 - (x1 - secEnd) * 0.55, 0); c.lineTo(x1, 0); c.stroke();
    c.fillStyle = 'rgba(60,40,10,0.8)';
    c.beginPath(); c.arc(x1 - (x1 - secEnd) * 0.58, 0, h * 0.1, 0, TAU); c.fill();
    // Section (grip).
    c.fillStyle = vg(h * 0.74, [[0, '#121214'], [0.25, '#3c3c42'], [1, '#060607']]);
    c.beginPath(); c.roundRect(barrelEnd - 1, -h * 0.74, secEnd - barrelEnd + 1, h * 1.48, [0, h * 0.25, h * 0.25, 0]); c.fill();
    // Barrel.
    c.fillStyle = resin(h * 0.92);
    c.beginPath(); c.roundRect(capEnd - 2, -h * 0.92, barrelEnd - capEnd + 2, h * 1.84, [0, h * 0.35, h * 0.35, 0]); c.fill();
    // Cap, posted on the end, with its band and clip.
    c.fillStyle = resin(h);
    c.beginPath(); c.roundRect(x0, -h, capEnd - x0, h * 2, [h, h * 0.2, h * 0.2, h]); c.fill();
    c.fillStyle = gold(h);
    c.fillRect(capEnd - L * 0.035, -h, L * 0.022, h * 2);
    c.beginPath(); c.roundRect(x0 + L * 0.05, -h * 0.17, L * 0.26, h * 0.34, h * 0.17); c.fill();
    c.beginPath(); c.arc(x0 + L * 0.31, 0, h * 0.26, 0, TAU); c.fill();
  },
};
