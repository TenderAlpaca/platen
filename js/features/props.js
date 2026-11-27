// Things on the desk: a mug of coffee, a pencil and a fountain pen.
// They sit beside the paper (screen space) and can be picked up. What they
// leave on the paper — rings, drops, a splash, lines, blots, inky thumbprints —
// goes into the document like a keystroke, so it replays, exports and undoes.

import { clamp } from '../util.js';

const TAU = Math.PI * 2;
const HOT_MS = 6 * 60 * 1000; // steam for the first few minutes
const HELD_ANGLE = 2.2;       // a right hand: tip down-left, the end up-right
const HAS_KEYBOARD = matchMedia('(hover: hover) and (pointer: fine)').matches;
const r1 = (v) => Math.round(v * 10) / 10;
const seed = () => (Math.random() * 4294967296) >>> 0;

export class Props {
  constructor(app) {
    this.app = app;
    this.cv = document.querySelector('#props');
    this.ctx = this.cv.getContext('2d');
    this.stage = document.querySelector('#stage');
    this.home = {};
    this.mug = null;       // where the mug is drawn
    this.held = null;      // 'pencil' | 'pen' in hand
    this.carry = null;     // the mug being carried
    this.stroke = null;    // a line being drawn
    this.anim = null;      // the mug sliding back
    this.inky = 0;         // thumbprints still to come after fitting a ribbon
    this.hotSince = performance.now();
    this.ptr = null;
    this.hover = null;
    this.raf = 0;
    this.lastMugTap = 0;
    this.stage.addEventListener('pointermove', (e) => this.onMove(e));
    this.stage.addEventListener('pointerup', (e) => this.onUp(e, false));
    this.stage.addEventListener('pointercancel', (e) => this.onUp(e, true));
    // A mouse leaving the desk takes the tool with it; a lifted finger leaves it where it was.
    this.stage.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && this.held && !this.stroke) { this.ptr = null; this.draw(); } });
  }

  get on() { return !!this.app.prefs.look.props; }

  /** Turned on: fresh coffee. */
  refill() { this.hotSince = performance.now(); this.tick(); }

  // ── layout ──────────────────────────────────────────────────────────
  layout() {
    if (!this.on) {
      this.cv.hidden = true;
      if (this.held) this.putDown(true);
      this.carry = this.stroke = this.anim = null;
      this.stage.style.cursor = '';
      return;
    }
    this.cv.hidden = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = innerWidth, H = innerHeight;
    this.dpr = dpr; this.W = W; this.H = H;
    this.cv.width = Math.round(W * dpr); this.cv.height = Math.round(H * dpr);
    this.cv.style.width = `${W}px`; this.cv.style.height = `${H}px`;
    const s = clamp(Math.min(W, H * 1.3) / 1100, 0.58, 1.05);
    this.s = s;
    const R = 64 * s;
    this.home.mug = { x: W - R * 1.6 - 26 * s, y: Math.min(H - R - 40 * s, H * 0.76), r: R, hand: 0.5 };
    const pl = 228 * s, nl = 200 * s;
    this.home.pencil = { x: 18 * s + pl * 0.48, y: Math.min(H - 120 * s, H * 0.68), len: pl, w: 11 * s, a: -0.34 };
    this.home.pen = { x: 30 * s + nl * 0.48, y: Math.min(H - 72 * s, H * 0.68 + 52 * s), len: nl, w: 13.5 * s, a: -0.22 };
    if (!this.carry && !this.anim) this.mug = { ...this.home.mug };
    this.draw();
    this.tick();
  }

  // ── hit tests ───────────────────────────────────────────────────────
  onTool(id, x, y, pad = 8) {
    const h = this.home[id];
    const c = Math.cos(-h.a), s = Math.sin(-h.a);
    const dx = x - h.x, dy = y - h.y;
    const lx = dx * c - dy * s, ly = dx * s + dy * c;
    return Math.abs(lx) <= h.len / 2 + pad / 2 && Math.abs(ly) <= h.w / 2 + pad;
  }

  onMug(x, y) {
    const m = this.mug;
    if (!m) return false;
    if (Math.hypot(x - m.x, y - m.y) <= m.r * 1.04) return true;
    const hx = m.x + Math.cos(m.hand) * m.r * 1.25, hy = m.y + Math.sin(m.hand) * m.r * 1.25;
    return Math.hypot(x - hx, y - hy) <= m.r * 0.42;
  }

  hit(x, y) {
    if (this.onMug(x, y)) return 'mug';
    for (const id of ['pencil', 'pen']) if (this.held !== id && this.onTool(id, x, y)) return id;
    return null;
  }

  /** The point on the sheet under (x, y), if it's the sheet you're typing on. */
  pagePoint(x, y) {
    const app = this.app, S = app.state;
    if (app.loading || app.replay.open || app.viewPage !== S.page || app.viewCarbon) return null;
    const pg = S.pages[S.page];
    const p = app.camera.screenToPage(x, y);
    if (!pg || p.x < 0 || p.y < 0 || p.x > pg.w || p.y > pg.h) return null;
    return p;
  }

  // ── pointer ─────────────────────────────────────────────────────────
  /** Called first on every press on the desk; true when a prop took it. */
  down(e) {
    if (!this.on || this.app.loading || this.app.replay.open) return false;
    const x = e.clientX, y = e.clientY;
    if (this.held) {
      e.preventDefault();
      const other = this.hit(x, y);
      if (other && other !== 'mug') { this.pickUp(other, x, y); return true; }
      if (other === 'mug' || this.onTool(this.held, x, y)) { this.putDown(); if (other === 'mug') this.grabMug(e); return true; }
      if (this.pagePoint(x, y)) { this.startStroke(e); return true; }
      this.putDown();
      return true;
    }
    const id = this.hit(x, y);
    if (!id) return false;
    e.preventDefault();
    this.app.audio.ensure();
    if (id === 'mug') this.grabMug(e);
    else this.pickUp(id, x, y);
    return true;
  }

  capture(e) { try { this.stage.setPointerCapture(e.pointerId); } catch { /* */ } }

  grabMug(e) {
    const now = performance.now();
    if (now - this.lastMugTap < 360) {
      this.lastMugTap = 0;
      this.refill();
      this.app.ui.hint('Fresh coffee', 'props', 1600);
    } else this.lastMugTap = now;
    const m = this.mug;
    this.anim = null;
    this.carry = { id: e.pointerId, dx: e.clientX - m.x, dy: e.clientY - m.y, lx: e.clientX, ly: e.clientY, lt: now, vx: 0, vy: 0, moved: 0, run: 0, drips: 0 };
    this.capture(e);
    this.stage.style.cursor = 'grabbing';
    this.draw();
  }

  pickUp(id, x, y) {
    this.held = id;
    this.ptr = { x, y };
    this.stage.style.cursor = 'none';
    this.app.ui.hint(HAS_KEYBOARD ? 'Draw on the paper. Esc or a click on the desk puts it down.' : 'Draw on the paper. Tap the desk to put it down.', 'props', 4200);
    this.draw();
  }

  putDown(quiet) {
    if (this.stroke) this.endStroke(true);
    this.held = null;
    this.stage.style.cursor = '';
    if (!quiet) this.app.ui.clearHint('props');
    this.draw();
  }

  onMove(e) {
    if (!this.on) return;
    const x = e.clientX, y = e.clientY, now = performance.now();
    const c = this.carry;
    if (c && e.pointerId === c.id) {
      const dt = Math.max(1, now - c.lt), step = Math.hypot(x - c.lx, y - c.ly);
      c.vx = c.vx * 0.55 + ((x - c.lx) / dt) * 0.45;
      c.vy = c.vy * 0.55 + ((y - c.ly) / dt) * 0.45;
      c.moved += step;
      this.mug.x = x - c.dx; this.mug.y = y - c.dy;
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
      return;
    }
    if (this.stroke && e.pointerId === this.stroke.id) { this.extend(x, y, now); return; }
    this.ptr = { x, y };
    if (this.held) { this.draw(); return; }
    const h = e.buttons ? null : this.hit(x, y);
    if (h !== this.hover) {
      this.hover = h;
      this.stage.style.cursor = h === 'mug' ? 'grab' : h ? 'pointer' : '';
    }
  }

  onUp(e, cancelled) {
    if (!this.on) return;
    const c = this.carry;
    if (c && e.pointerId === c.id) {
      this.carry = null;
      this.stage.style.cursor = this.hit(e.clientX, e.clientY) === 'mug' ? 'grab' : '';
      const m = this.mug;
      const p = !cancelled && c.moved > 6 ? this.pagePoint(m.x, m.y) : null;
      if (p) {
        // Set down on the paper: the ring stays when the mug goes back.
        const r = clamp((m.r * 0.84) / this.app.camera.k, 20, 140);
        const speed = Math.hypot(c.vx, c.vy);
        this.mark({ k: 'stain', s: 'ring', x: r1(p.x), y: r1(p.y), r: r1(r), a: 0, v: 1, seed: seed() });
        if (speed > 1.1) this.mark({ k: 'stain', s: 'splash', x: r1(p.x), y: r1(p.y), r: r1(r), a: Math.round(Math.atan2(c.vy, c.vx) * 100) / 100, v: Math.min(1, speed / 2.4), seed: seed() });
        this.app.audio.cup(1);
        this.goHome(450);
      } else {
        if (c.moved > 6) this.app.audio.cup(0.5);
        this.goHome(0);
      }
      return;
    }
    if (this.stroke && e.pointerId === this.stroke.id) this.endStroke(cancelled);
  }

  /** A plain tap on the sheet (no drag): inky fingers leave a print. */
  tap(x, y) {
    if (!this.on || this.inky <= 0 || this.held) return;
    const p = this.pagePoint(x, y);
    if (!p) return;
    const v = [0.45, 0.7, 1][this.inky - 1] ?? 1;
    this.inky--;
    this.mark({ k: 'stain', s: 'thumb', x: r1(p.x), y: r1(p.y), r: r1(21 + Math.random() * 5), a: Math.round((Math.random() - 0.5) * 120) / 100, v, seed: seed() });
    if (!this.inky) this.app.ui.hint('That’s the last of the ink on your fingers', 'inky', 2600);
  }

  ribbonFitted() {
    if (!this.on) return;
    this.inky = 3;
    this.app.ui.hint('New ribbon, inky fingers: your next taps on the paper leave prints', 'inky', 4500);
  }

  mark(ev) { this.app.append({ t: this.app.docT(), ...ev }); }

  goHome(delay) {
    const reduce = this.app.reducedMotion;
    this.anim = { from: { ...this.mug }, t0: performance.now() + delay, dur: reduce ? 0 : 340 };
    this.draw();
    this.tick();
  }

  // ── lines ───────────────────────────────────────────────────────────
  startStroke(e) {
    const p = this.pagePoint(e.clientX, e.clientY);
    const now = performance.now();
    this.stroke = { id: e.pointerId, tool: this.held, pts: [r1(p.x), r1(p.y)], lt: now, lx: e.clientX, ly: e.clientY, still: now, blot: null, sound: this.app.audio.scribble(this.held) };
    this.ptr = { x: e.clientX, y: e.clientY };
    this.capture(e);
    this.draw();
    this.tick();
  }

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
  }

  commitBlot() {
    const b = this.stroke.blot;
    this.stroke.blot = null;
    if (b && b.r > 0.9) this.mark({ k: 'stain', s: 'blot', x: b.x, y: b.y, r: r1(b.r), a: 0, v: 1, seed: seed() });
  }

  endStroke(cancelled) {
    const s = this.stroke;
    this.stroke = null;
    s.sound?.end();
    if (!cancelled) {
      if (s.blot) { this.stroke = s; this.commitBlot(); this.stroke = null; }
      this.mark({ k: 'draw', tool: s.tool, pts: s.pts });
    }
    this.draw();
  }

  // ── animation ───────────────────────────────────────────────────────
  steam(now) {
    if (this.app.reducedMotion) return 0;
    const age = now - this.hotSince;
    return age < HOT_MS ? Math.min(1, (HOT_MS - age) / 60000) : 0;
  }

  tick() {
    if (this.raf || !this.on) return;
    const loop = (t) => {
      this.raf = 0;
      if (!this.on) return;
      const now = performance.now();
      let busy = false;
      if (this.anim) {
        const A = this.anim, h = this.home.mug;
        const p = A.dur ? clamp((now - A.t0) / A.dur, 0, 1) : now >= A.t0 ? 1 : 0;
        const e = 1 - Math.pow(1 - p, 3);
        this.mug = { ...h, x: A.from.x + (h.x - A.from.x) * e, y: A.from.y + (h.y - A.from.y) * e };
        if (p >= 1) this.anim = null;
        busy = true;
      }
      // A fountain pen resting on the paper bleeds a blot.
      const s = this.stroke;
      if (s && s.tool === 'pen') {
        const still = now - s.still;
        if (still > 650) {
          const n = s.pts.length;
          s.blot = { x: s.pts[n - 2], y: s.pts[n - 1], r: 1.1 + Math.min(1, (still - 650) / 2600) * 3.4 };
        }
        busy = true;
      }
      const st = this.steam(now) > 0;
      if (busy || (st && t - (this.lastDraw || 0) > 40)) this.draw(now);
      if (busy || st) this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  // ── drawing ─────────────────────────────────────────────────────────
  draw(now = performance.now()) {
    if (!this.on || !this.dpr) return;
    this.lastDraw = now;
    const c = this.ctx, d = this.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    c.setTransform(d, 0, 0, d, 0, 0);
    for (const id of ['pen', 'pencil']) {
      if (this.held === id) continue;
      const h = this.home[id];
      this.toolShadow(c, h.x, h.y, h.a, h.len, h.w, 3, 5, 6);
      this.drawTool(c, id, h.x, h.y, h.a, h.len, h.w);
    }
    this.drawMug(c, this.mug, !!this.carry, now);
    if (this.stroke) this.drawPreview(c, this.stroke);
    if (this.held && this.ptr) this.drawHeld(c, this.held, this.ptr.x, this.ptr.y, !!this.stroke);
  }

  toolShadow(c, x, y, a, len, w, ox, oy, blur) {
    const s = this.s;
    c.save();
    c.translate(x + ox * s, y + oy * s);
    c.rotate(a);
    c.shadowColor = 'rgba(18,10,4,0.5)';
    c.shadowBlur = blur * s;
    c.fillStyle = 'rgba(18,10,4,0.35)';
    c.beginPath();
    c.roundRect(-len / 2, -w * 0.42, len, w * 0.84, w * 0.4);
    c.fill();
    c.restore();
  }

  drawTool(c, id, x, y, a, len, w) {
    c.save();
    c.translate(x, y);
    c.rotate(a);
    if (id === 'pencil') this.pencilShape(c, len, w); else this.penShape(c, len, w);
    c.restore();
  }

  /** A tool in the hand, tip at (x, y). Its shadow meets the tip when it touches the paper. */
  drawHeld(c, id, x, y, pressing) {
    const h = this.home[id], s = this.s;
    const len = h.len * 0.76, a = HELD_ANGLE;
    const dx = Math.cos(a), dy = Math.sin(a);
    const cx = x - (dx * len) / 2, cy = y - (dy * len) / 2;
    const bx = x - dx * len, by = y - dy * len;
    const lift = pressing ? 1 : 8;
    c.save();
    c.strokeStyle = 'rgba(18,10,4,0.28)';
    c.lineCap = 'round';
    c.lineWidth = h.w * 0.85;
    c.shadowColor = 'rgba(18,10,4,0.4)';
    c.shadowBlur = 7 * s;
    c.beginPath();
    c.moveTo(x + lift * 0.6 * s, y + lift * s);
    c.lineTo(bx + 34 * s, by + 46 * s);
    c.stroke();
    c.restore();
    this.drawTool(c, id, cx, cy, a, len, h.w * 1.08);
  }

  drawPreview(c, st) {
    const cam = this.app.camera, k = cam.k, p = st.pts;
    c.save();
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = st.tool === 'pen' ? 'rgba(22,34,84,0.88)' : 'rgba(60,60,66,0.55)';
    c.lineWidth = (st.tool === 'pen' ? 1.05 : 0.8) * k;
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
  }

  // ── the mug, seen from above ────────────────────────────────────────
  handlePath(c, r) {
    c.beginPath();
    c.roundRect(r * 0.86, -r * 0.27, r * 0.7, r * 0.54, r * 0.25);
    c.roundRect(r * 1.08, -r * 0.12, r * 0.3, r * 0.24, r * 0.11);
  }

  drawMug(c, m, lifted, now) {
    if (!m) return;
    const s = this.s, r = m.r * (lifted ? 1.05 : 1);
    c.save();
    c.translate(m.x, m.y);
    // Shadow: wider and further off when it's in the air.
    c.save();
    c.shadowColor = 'rgba(18,10,4,0.5)';
    c.shadowBlur = (lifted ? 26 : 10) * s;
    c.shadowOffsetX = (lifted ? 14 : 3) * s;
    c.shadowOffsetY = (lifted ? 22 : 6) * s;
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
  }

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
  }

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
  }
}
