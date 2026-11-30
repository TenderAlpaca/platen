// The lighter: hold its flame to a sheet for a moment and the sheet catches.
// Mixed into Props (js/features/props.js): `this` is the Props instance.

import { TAU } from './shared.js';
import { shadowOffset } from '../../render/light.js';

/** How long the flame has to be held to the paper before it catches (ms). */
export const CATCH_MS = 900;

export const LighterTool = {
  /** Pressed on the sheet on show: the paper starts to brown under the flame. */
  startLighting(e, x, y) {
    const app = this.app, cam = app.camera, pg = app.state.pages[app.viewPage];
    const p = cam.screenToPage?.(x, y);
    if (!pg || !p || p.x < 0 || p.y < 0 || p.x > pg.w || p.y > pg.h || app.viewCarbon) return false;
    this.lighting = { id: e.pointerId, x, y, p, t0: performance.now() };
    this.ptr = { x, y };
    this.capture(e);
    app.audio.flick();
    this.tick();
    return true;
  },

  /** Moved too far, or let go too soon: it doesn't catch. */
  stopLighting() {
    this.lighting = null;
    this.draw();
  },

  /** Called every frame while the flame is on the paper. */
  checkLighting(now) {
    const L = this.lighting;
    if (!L || now - L.t0 < CATCH_MS) return;
    this.lighting = null;
    const at = L.p;
    this.putDown(true);
    this.app.burnSheet(at);
  },

  /** The lighter in hand, flame at (x, y): a steel case, its lid flipped open. */
  drawLighter(c, x, y, now, held) {
    const s = (this.s || 1) * 1.15;
    const flick = Math.sin(now / 70) * 0.6 + Math.sin(now / 41) * 0.4;
    const L = this.lighting, k = L ? Math.min(1, (now - L.t0) / CATCH_MS) : 0;
    // Under the flame, the paper browns: a spot that darkens and spreads.
    if (L) {
      const r = (6 + 16 * k) * s;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(40,22,8,${0.25 + 0.6 * k})`);
      g.addColorStop(0.55, `rgba(110,62,20,${0.35 * k})`);
      g.addColorStop(1, 'rgba(150,100,40,0)');
      c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    }
    // The flame's tip is where you point; the case sits below it.
    const fh = (24 + (L ? 8 : 0) + flick * 2) * s, fw = (9 + (L ? 3 : 0)) * s;
    const W = 22 * s, H = 34 * s, fx = x, fy = y, cx = fx + 4 * s, top = fy + fh + 10 * s;
    c.save();
    c.shadowColor = 'rgba(10,6,2,0.45)'; c.shadowBlur = 10 * s; const sd = shadowOffset(9.4 * s); c.shadowOffsetX = sd.x; c.shadowOffsetY = sd.y;
    const steel = c.createLinearGradient(cx - W / 2, 0, cx + W / 2, 0);
    steel.addColorStop(0, '#8d9096'); steel.addColorStop(0.35, '#e8eaee'); steel.addColorStop(0.55, '#b9bcc2'); steel.addColorStop(1, '#6d7076');
    c.fillStyle = steel;
    c.beginPath(); c.roundRect(cx - W / 2, top, W, H, 3.5 * s); c.fill();
    c.restore();
    c.strokeStyle = 'rgba(40,40,46,0.4)'; c.lineWidth = 0.8;
    c.beginPath(); c.moveTo(cx - W / 2, top + H * 0.3); c.lineTo(cx + W / 2, top + H * 0.3); c.stroke();
    // The lid, flipped open to the right.
    c.fillStyle = steel;
    c.beginPath(); c.roundRect(cx + W / 2 - 1, top - H * 0.42, W * 0.42, H * 0.46, 2.5 * s); c.fill();
    // The chimney, with its holes, and the wheel.
    c.fillStyle = '#c9ccd1';
    c.fillRect(cx - W * 0.32, top - 11 * s, W * 0.5, 11 * s);
    c.fillStyle = 'rgba(30,30,34,0.55)';
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { c.beginPath(); c.arc(cx - W * 0.22 + i * W * 0.14, top - 8 * s + j * 4 * s, 1.1 * s, 0, TAU); c.fill(); }
    c.fillStyle = '#55585e';
    c.beginPath(); c.arc(cx + W * 0.28, top - 6 * s, 4.2 * s, 0, TAU); c.fill();
    // The flame: blue at its root, then yellow, leaning a little as it moves.
    const base = top - 10 * s, tipx = fx + flick * 1.5 * s, tipy = fy;
    const fg = c.createLinearGradient(cx, base, tipx, tipy);
    fg.addColorStop(0, 'rgba(90,140,255,0.85)');
    fg.addColorStop(0.18, 'rgba(255,240,180,0.95)');
    fg.addColorStop(0.6, 'rgba(255,170,50,0.9)');
    fg.addColorStop(1, 'rgba(255,110,20,0)');
    c.save();
    c.globalCompositeOperation = held ? 'lighter' : 'source-over';
    c.fillStyle = fg;
    c.beginPath();
    c.moveTo(cx - fw / 2 - 2 * s, base);
    c.quadraticCurveTo(cx - fw * 0.8, (base + tipy) / 2, tipx, tipy);
    c.quadraticCurveTo(cx + fw * 0.8, (base + tipy) / 2, cx + fw / 2 - 2 * s, base);
    c.closePath(); c.fill();
    const glow = c.createRadialGradient(tipx, (base + tipy) / 2, 0, tipx, (base + tipy) / 2, fh * 1.4);
    glow.addColorStop(0, 'rgba(255,180,80,0.22)'); glow.addColorStop(1, 'rgba(255,180,80,0)');
    c.fillStyle = glow; c.beginPath(); c.arc(tipx, (base + tipy) / 2, fh * 1.4, 0, TAU); c.fill();
    c.restore();
  },
};
