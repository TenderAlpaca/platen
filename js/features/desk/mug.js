// The mug of coffee: carried, set down (rings, drops, splashes), and drawn from above.
// Mixed into Props (js/features/props.js): `this` is the Props instance.

import { clamp } from '../../util.js';
import { TAU, r1, seed } from './shared.js';
import { shadowOffset } from '../../render/light.js';

export const MugTool = {
  /** The mug moves to (mx, my), following the pointer at (x, y). Carried too fast over the paper, it spills. */
  carryTo(c, mx, my, now, x = mx, y = my) {
    const dt = Math.max(1, now - c.lt), step = Math.hypot(x - c.lx, y - c.ly);
    c.vx = c.vx * 0.55 + ((x - c.lx) / dt) * 0.45;
    c.vy = c.vy * 0.55 + ((y - c.ly) / dt) * 0.45;
    c.moved += step;
    this.mug.x = mx; this.mug.y = my;
    // Carried too fast over the paper, it spills.
    const speed = Math.hypot(c.vx, c.vy);
    if (speed > 1.6 && c.drips < 5 && this.pagePoint(this.mug.x, this.mug.y)) {
      c.run += step;
      if (c.run > 80) {
        c.run = 0;
        if (Math.random() < 0.6) {
          const back = Math.atan2(-c.vy, -c.vx) + (Math.random() - 0.5) * 1.2, d = this.mug.r * (0.2 + Math.random() * 0.5);
          const p = this.pagePoint(this.mug.x + Math.cos(back) * d, this.mug.y + Math.sin(back) * d);
          if (p) { this.mark({ k: 'stain', s: 'drop', x: r1(p.x), y: r1(p.y), r: r1(1.5 + Math.random() * 3.2), a: 0, v: 1, seed: seed() }); c.drips++; }
        }
      }
    }
    c.lx = x; c.ly = y; c.lt = now;
    this.draw();
  },

  /** The mug set down on the paper: the ring stays when it goes back. In a hurry, it splashes. */
  setDown(c, p, fromHand) {
    const m = this.mug;
    const r = clamp((m.r * 0.84) / this.app.camera.k, 20, 140);
    const speed = Math.hypot(c.vx, c.vy);
    this.mark({ k: 'stain', s: 'ring', x: r1(p.x), y: r1(p.y), r: r1(r), a: 0, v: 1, seed: seed() });
    if (speed > 1.1) this.mark({ k: 'stain', s: 'splash', x: r1(p.x), y: r1(p.y), r: r1(r), a: Math.round(Math.atan2(c.vy, c.vx) * 100) / 100, v: Math.min(1, speed / 2.4), seed: seed() });
    this.app.audio.cup(1);
    if (fromHand) {
      this.held = null; this.cup = null;
      this.stage.style.cursor = '';
      this.app.ui.clearHint('props');
      this.app.toolrail?.sync();
    }
    this.goHome(450);
  },

  mark(ev) { this.app.append({ t: this.app.docT(), ...ev }); },

  /** The mug goes back: to its place on the desk, or shrinking into its button on the rail. */
  goHome(delay) {
    if (!this.mug) return;
    const reduce = this.app.reducedMotion;
    let to = this.home.mug, vanish = false;
    if (!this.on) {
      const b = this.app.toolrail?.anchor('mug');
      to = b ? { ...this.home.mug, x: b.left + b.width / 2, y: b.top + b.height / 2, r: 9 } : { ...this.home.mug, r: 0 };
      vanish = true;
    }
    this.anim = { from: { ...this.mug }, to, vanish, t0: performance.now() + delay, dur: reduce ? 0 : vanish ? 300 : 340 };
    this.cv.hidden = false;
    this.draw();
    this.tick();
  },

  // ── the mug, seen from above ────────────────────────────────────────
  handlePath(c, r) {
    c.beginPath();
    c.roundRect(r * 0.86, -r * 0.27, r * 0.7, r * 0.54, r * 0.25);
    c.roundRect(r * 1.08, -r * 0.12, r * 0.3, r * 0.24, r * 0.11);
  },

  drawMug(c, m, lifted, now) {
    if (!m) return;
    const s = this.s, r = m.r * (lifted ? 1.05 : 1);
    c.save();
    c.translate(m.x, m.y);
    // Shadow: wider and further off when it's in the air.
    c.save();
    c.shadowColor = 'rgba(18,10,4,0.5)';
    c.shadowBlur = (lifted ? 26 : 10) * s;
    const sd = shadowOffset(lifted ? 26 : 6.7);
    c.shadowOffsetX = sd.x * s;
    c.shadowOffsetY = sd.y * s;
    c.fillStyle = '#d8d0c2';
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
    c.rotate(m.hand);
    this.handlePath(c, r); c.fill('evenodd');
    c.restore();
    // Handle.
    c.save();
    c.rotate(m.hand);
    const hg = c.createLinearGradient(0, -r * 0.27, 0, r * 0.27);
    hg.addColorStop(0, '#f6f1e7'); hg.addColorStop(0.55, '#ddd5c6'); hg.addColorStop(1, '#b9b0a0');
    c.fillStyle = hg;
    this.handlePath(c, r); c.fill('evenodd');
    c.restore();
    // Rim and body.
    const bg = c.createRadialGradient(-r * 0.4, -r * 0.45, r * 0.1, 0, 0, r);
    bg.addColorStop(0, '#fbf7ef'); bg.addColorStop(0.7, '#e6dfd1'); bg.addColorStop(1, '#c7bdac');
    c.fillStyle = bg;
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
    // Inside wall: in shade on the side facing the light.
    const wg = c.createLinearGradient(-r * 0.6, -r * 0.6, r * 0.6, r * 0.6);
    wg.addColorStop(0, '#8f877b'); wg.addColorStop(0.55, '#cfc7b9'); wg.addColorStop(1, '#f1ebe0');
    c.fillStyle = wg;
    c.beginPath(); c.arc(0, 0, r * 0.865, 0, TAU); c.fill();
    // Coffee.
    const heat = this.steam(now);
    const cg = c.createRadialGradient(-r * 0.15, -r * 0.15, r * 0.05, 0, 0, r * 0.78);
    cg.addColorStop(0, '#46291a'); cg.addColorStop(0.8, '#2c180c'); cg.addColorStop(1, '#1d1007');
    c.fillStyle = cg;
    c.beginPath(); c.arc(0, 0, r * 0.78, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(168,118,68,0.55)';
    c.lineWidth = 1.3 * s;
    c.beginPath(); c.arc(0, 0, r * 0.775, 0, TAU); c.stroke();
    if (heat <= 0) {
      // Gone cold: a tide line where it's been sitting.
      c.strokeStyle = 'rgba(120,80,45,0.35)';
      c.lineWidth = 1 * s;
      c.beginPath(); c.arc(0, 0, r * 0.82, 0, TAU); c.stroke();
    }
    // The lamp reflected in the coffee.
    c.save();
    c.translate(-r * 0.28, -r * 0.3);
    c.rotate(-0.65);
    const hl = c.createRadialGradient(0, 0, 0, 0, 0, r * 0.24);
    hl.addColorStop(0, `rgba(255,248,235,${heat > 0 ? 0.42 : 0.26})`); hl.addColorStop(1, 'rgba(255,248,235,0)');
    c.fillStyle = hl;
    c.scale(1, 0.5);
    c.beginPath(); c.arc(0, 0, r * 0.24, 0, TAU); c.fill();
    c.restore();
    // Steam.
    if (heat > 0) {
      const t = now / 1000;
      c.lineCap = 'round';
      for (let w = 0; w < 3; w++) {
        let px = null, py = null;
        for (let i = 0; i <= 14; i++) {
          const u = i / 14;
          const x = (w - 1) * r * 0.26 + Math.sin(u * 4.6 + t * (1.3 + w * 0.37) + w * 2.1) * r * 0.2 * (0.35 + u) - u * r * 0.18;
          const y = r * 0.2 - u * r * 1.75;
          if (px != null) {
            const a = Math.sin(Math.PI * u) * (0.07 + 0.05 * Math.sin(t * 0.9 + w)) * heat;
            c.strokeStyle = `rgba(255,252,246,${a.toFixed(3)})`;
            c.lineWidth = (5 + u * 7) * s;
            c.beginPath(); c.moveTo(px, py); c.lineTo(x, y); c.stroke();
          }
          px = x; py = y;
        }
      }
    }
    c.restore();
  },
};
