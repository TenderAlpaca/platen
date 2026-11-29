// Things to use on the paper: a pencil, a fountain pen, a black marker,
// redaction tape, rubber stamps, correction fluid, the eraser, the loupe, the
// iron and a mug of coffee. This file holds what they share (picking up,
// putting down, the pointer, the animation loop); each tool's own work is in
// desk/ and mixed in at the bottom. They come from the tool
// rail on the right; with "A mug and pens on the desk" on, the mug, pencil
// and pen also sit beside the paper (screen space) and can be picked up there. What they
// leave on the paper — rings, drops, a splash, lines, blots, inky thumbprints —
// goes into the document like a keystroke, so it replays, exports and undoes.

import { clamp } from '../util.js';
import { HOT_MS, HELD_ANGLE, HAS_KEYBOARD, r1, isDesk, isCellTool, LOUPE_MAGS, seed } from './desk/shared.js';
import { IronTool } from './desk/iron.js';
import { RedactionTools } from './desk/redaction.js';
import { CorrectionTools } from './desk/correction.js';
import { LoupeTool } from './desk/loupe.js';
import { MugTool } from './desk/mug.js';
import { PenTools } from './desk/pens.js';
export { stampDate } from './desk/shared.js';

export class Props {
  constructor(app) {
    this.app = app;
    this.cv = document.querySelector('#props');
    this.ctx = this.cv.getContext('2d');
    this.stage = document.querySelector('#stage');
    this.home = {};
    this.mug = null;       // where the mug is drawn
    this.held = null;      // 'pencil' | 'pen' | 'marker' | 'tape' | 'stamp' | 'mug' in hand
    this.carry = null;     // the desk mug being dragged
    this.cup = null;       // the mug in hand (taken from the rail): how it's moving
    this.stroke = null;    // a line being drawn
    this.anim = null;      // the mug sliding back
    this.inky = 0;         // thumbprints still to come after fitting a ribbon
    this.redact = null;    // a redaction being dragged out
    this.paint = null;     // fluid being brushed on, or an eraser being rubbed
    this.loupe = { el: document.querySelector('#loupe'), mag: 0, raf: 0 };
    this.stampSpec = null; // the stamp in your hand
    this.nextStamp = null; // its tilt and inking for the next press
    this.pressAt = 0;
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
  /** The layer shows when the desk things are out, when something is in your hand, or while the mug goes back. */
  get shown() { return this.on || !!this.held || !!this.anim; }

  /** Turned on: fresh coffee. */
  refill() { this.hotSince = performance.now(); this.tick(); }

  // ── layout ──────────────────────────────────────────────────────────
  layout() {
    if (!this.on) this.carry = null;
    if (!this.shown) {
      this.cv.hidden = true;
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
    // Left of the tool rail, with room for the handle.
    this.home.mug = { x: W - R * 1.6 - 84 * s, y: Math.min(H - R - Math.max(64, 76 * s), H * 0.74), r: R, hand: 0.5 };
    const pl = 228 * s, nl = 200 * s;
    this.home.pencil = { x: 18 * s + pl * 0.48, y: Math.min(H - 120 * s, H * 0.68), len: pl, w: 11 * s, a: -0.34 };
    this.home.pen = { x: 30 * s + nl * 0.48, y: Math.min(H - 72 * s, H * 0.68 + 52 * s), len: nl, w: 13.5 * s, a: -0.22 };
    this.home.fluid = { len: 150 * s, w: 12 * s };
    if (!this.carry && !this.anim && this.held !== 'mug') this.mug = this.on ? { ...this.home.mug } : null;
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
    if (!this.on) return null;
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
    if (!this.shown || this.app.loading || this.app.replay.open) return false;
    const x = e.clientX, y = e.clientY;
    if (this.held === 'mug') {
      // Set it down where you press (a finger has no hover, so the mug comes to it).
      e.preventDefault();
      this.app.audio.ensure();
      this.mug.x = x; this.mug.y = y;
      const p = this.pagePoint(x, y);
      if (p) this.setDown(this.cup, p, true); else this.putDown();
      return true;
    }
    if (this.held) {
      e.preventDefault();
      this.app.audio.ensure();
      const other = this.hit(x, y);
      if (other && other !== 'mug') { this.pickUp(other, x, y); return true; }
      if (other === 'mug' || (this.on && isDesk(this.held) && this.onTool(this.held, x, y))) { this.putDown(); if (other === 'mug') this.grabMug(e); return true; }
      if (this.held === 'loupe' && this.app.camera.screenToPage && this.onSheet(x, y)) {
        // A click changes the magnification.
        this.loupe.mag = (this.loupe.mag + 1) % LOUPE_MAGS.length;
        this.ptr = { x, y };
        this.renderLoupe();
        return true;
      }
      // The iron works on any sheet you're looking at, not just the one in the machine.
      if (this.held === 'iron' && !this.app.viewCarbon && !this.app.replay.open && this.onSheet(x, y)) { this.ptr = { x, y }; this.startIron(e); return true; }
      const p = this.pagePoint(x, y);
      if (p) {
        this.ptr = { x, y };
        if (this.held === 'stamp') this.pressStamp(p);
        else if (this.held === 'iron') this.startIron(e);
        else if (this.held === 'marker' || this.held === 'tape') this.startRedact(e, p);
        else if (isCellTool(this.held)) this.startPaint(e, p);
        else this.startStroke(e);
        return true;
      }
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

  pickUp(id, x, y, spec) {
    if (this.stroke) this.endStroke(true);
    if (this.redact) this.endRedact(true);
    if (this.paint) this.endPaint(true);
    if (this.held === 'loupe' && id !== 'loupe') this.showLoupe(false);
    if (this.held === 'mug' && id !== 'mug') this.putDown(true);
    this.held = id;
    if (id === 'stamp') { this.stampSpec = spec; this.rollStamp(); }
    if (x != null) this.ptr = { x, y };
    this.stage.style.cursor = id === 'tape' ? 'crosshair' : 'none';
    if (id === 'loupe') this.showLoupe(true);
    const click = HAS_KEYBOARD ? 'click' : 'tap';
    const off = id === 'mug' ? (HAS_KEYBOARD ? 'Esc puts it back.' : 'Tap the desk to put it back.')
      : HAS_KEYBOARD ? 'Esc or a click on the desk puts it down.' : 'Tap the desk to put it down.';
    const what = id === 'stamp' ? `${HAS_KEYBOARD ? 'Click' : 'Tap'} the paper to stamp.`
      : id === 'marker' || id === 'tape' ? `Drag across the text to black it out, or ${click} a word.`
      : id === 'mug' ? `Set it down on the paper with a ${click} to leave a ring. Rush it and it spills.`
      : id === 'fluid' ? `${click[0].toUpperCase() + click.slice(1)} a letter or drag along a word to paint it out. Let it dry before you type on it.`
      : id === 'eraser' ? `Rub out a letter through the shield with a ${click}, or drag along a word. A faint ghost stays.`
      : id === 'loupe' ? `Move it over the paper. ${HAS_KEYBOARD ? 'Click' : 'Tap'} to change the magnification.`
      : id === 'iron' ? `Press it on a creased sheet and run it over the paper, or just ${click}. Each pass flattens it a little more; it never goes quite flat.`
      : 'Draw on the paper.';
    this.app.ui.hint(`${what} ${off}`, 'props', 4500);
    this.layout();
    if (id === 'mug') {
      // Off the desk if it was there, into your hand.
      this.anim = this.carry = null;
      const now = performance.now(), at = this.ptr || { x: this.home.mug.x, y: this.home.mug.y };
      this.mug = { ...this.home.mug, x: at.x, y: at.y };
      this.cup = { lx: at.x, ly: at.y, lt: now, vx: 0, vy: 0, moved: 0, run: 0, drips: 0 };
      this.draw();
      this.tick();
    }
    this.app.toolrail?.sync();
  }

  putDown(quiet) {
    if (this.ironing) this.endIron(true);
    this.puffs = [];
    if (this.stroke) this.endStroke(true);
    if (this.redact) this.endRedact(true);
    if (this.paint) this.endPaint(true);
    if (this.held === 'loupe') this.showLoupe(false);
    const mug = this.held === 'mug';
    this.held = null;
    this.cup = null;
    this.stage.style.cursor = '';
    if (!quiet) this.app.ui.clearHint('props');
    if (mug) this.goHome(0);
    this.layout();
    this.app.toolrail?.sync();
  }

  onMove(e) {
    if (!this.shown) return;
    const x = e.clientX, y = e.clientY, now = performance.now();
    if (this.held === 'mug' && this.cup) { this.ptr = { x, y }; this.carryTo(this.cup, x, y, now); return; }
    const c = this.carry;
    if (c && e.pointerId === c.id) { this.carryTo(c, x - c.dx, y - c.dy, now, x, y); return; }
    if (this.stroke && e.pointerId === this.stroke.id) { this.extend(x, y, now); return; }
    if (this.redact && e.pointerId === this.redact.id) { this.moveRedact(x, y, now); return; }
    if (this.paint && e.pointerId === this.paint.id) { this.movePaint(x, y, now); return; }
    if (this.ironing && e.pointerId === this.ironing.id) { this.moveIron(x, y, now); return; }
    this.ptr = { x, y };
    if (this.held === 'loupe') { this.renderLoupe(); return; }
    if (this.held) { this.draw(); return; }
    const h = e.buttons ? null : this.hit(x, y);
    if (h !== this.hover) {
      this.hover = h;
      this.stage.style.cursor = h === 'mug' ? 'grab' : h ? 'pointer' : '';
    }
  }

  onUp(e, cancelled) {
    if (!this.shown) return;
    if (this.redact && e.pointerId === this.redact.id) { this.endRedact(cancelled); return; }
    if (this.paint && e.pointerId === this.paint.id) { this.endPaint(cancelled); return; }
    if (this.ironing && e.pointerId === this.ironing.id) { this.endIron(cancelled); return; }
    const c = this.carry;
    if (c && e.pointerId === c.id) {
      this.carry = null;
      this.stage.style.cursor = this.hit(e.clientX, e.clientY) === 'mug' ? 'grab' : '';
      const m = this.mug;
      const p = !cancelled && c.moved > 6 ? this.pagePoint(m.x, m.y) : null;
      if (p) this.setDown(c, p);
      else {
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

  // ── animation ───────────────────────────────────────────────────────
  steam(now) {
    if (this.app.reducedMotion || !this.mug) return 0;
    const age = now - this.hotSince;
    return age < HOT_MS ? Math.min(1, (HOT_MS - age) / 60000) : 0;
  }

  tick() {
    if (this.raf || !this.shown) return;
    const loop = (t) => {
      this.raf = 0;
      if (!this.shown) return;
      const now = performance.now();
      let busy = false;
      if (this.anim) {
        const A = this.anim, h = A.to;
        const p = A.dur ? clamp((now - A.t0) / A.dur, 0, 1) : now >= A.t0 ? 1 : 0;
        const e = 1 - Math.pow(1 - p, 3);
        this.mug = { ...h, x: A.from.x + (h.x - A.from.x) * e, y: A.from.y + (h.y - A.from.y) * e, r: A.from.r + (h.r - A.from.r) * e };
        if (p >= 1) {
          this.anim = null;
          if (A.vanish) { this.mug = null; this.layout(); return; }
        }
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
      if (now - this.pressAt < 200) busy = true; // the stamp lifting off the paper
      if (this.puffs?.length) {
        // Steam from the iron, until the last wisp has gone.
        this.puffs = this.puffs.filter((p) => now - p.t < 700);
        if (this.puffs.length) busy = true;
      }
      const st = this.steam(now) > 0;
      if (busy || (st && t - (this.lastDraw || 0) > 40)) this.draw(now);
      if (busy || st) this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  // ── drawing ─────────────────────────────────────────────────────────
  draw(now = performance.now()) {
    if (!this.shown || !this.dpr) return;
    this.lastDraw = now;
    const c = this.ctx, d = this.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    c.setTransform(d, 0, 0, d, 0, 0);
    if (this.on) {
      for (const id of ['pen', 'pencil']) {
        if (this.held === id) continue;
        const h = this.home[id];
        this.toolShadow(c, h.x, h.y, h.a, h.len, h.w, 3, 5, 6);
        this.drawTool(c, id, h.x, h.y, h.a, h.len, h.w);
      }
    }
    if (this.mug) this.drawMug(c, this.mug, !!this.carry || this.held === 'mug' || !!this.anim?.vanish, now);
    if (this.stroke) this.drawPreview(c, this.stroke);
    if (this.redact) this.drawRedactPreview(c, this.redact);
    if (this.paint) this.drawPaintPreview(c, this.paint);
    if (this.held === 'stamp') this.drawHeldStamp(c, now);
    else if (this.held === 'eraser') { if (this.ptr) this.drawShield(c, this.ptr.x, this.ptr.y, !!this.paint); }
    else if (this.held === 'iron') { if (this.ptr) this.drawIron(c, this.ptr.x, this.ptr.y, !!this.ironing, now); }
    else if (this.held && this.held !== 'tape' && this.held !== 'mug' && this.held !== 'loupe' && this.ptr) this.drawHeld(c, this.held, this.ptr.x, this.ptr.y, !!this.stroke || !!this.redact || !!this.paint);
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
    if (id === 'pencil') this.pencilShape(c, len, w); else if (id === 'marker') this.markerShape(c, len, w);
    else if (id === 'fluid') this.fluidShape(c, len, w); else this.penShape(c, len, w);
    c.restore();
  }

  /** A tool in the hand, tip at (x, y). Its shadow meets the tip when it touches the paper. */
  drawHeld(c, id, x, y, pressing) {
    const s = this.s || 1;
    const h = this.home[id] || { len: 150 * s, w: 17 * s };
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
}

// Each desk tool lives in its own file under desk/; they all work on the one Props instance.
Object.assign(Props.prototype, IronTool, RedactionTools, CorrectionTools, LoupeTool, MugTool, PenTools);
