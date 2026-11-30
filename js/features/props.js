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
import { shadowOffset } from '../render/light.js';
import { TAU, HOT_MS, HELD_ANGLE, HAS_KEYBOARD, r1, isDesk, isCellTool, LOUPE_MAGS, seed } from './desk/shared.js';
import { IronTool } from './desk/iron.js';
import { RedactionTools } from './desk/redaction.js';
import { CorrectionTools } from './desk/correction.js';
import { LoupeTool } from './desk/loupe.js';
import { MugTool } from './desk/mug.js';
import { PenTools } from './desk/pens.js';
import { LighterTool } from './desk/lighter.js';
export { stampDate } from './desk/shared.js';

// On a touchscreen a tool works a little above the fingertip, at a ring you can see, so the finger
// isn't covering the very spot it's working on. A quick tap still acts right under the finger.
/** How far above the fingertip (CSS px), for the tools that don't say otherwise. */
const LIFT = 64;
/** Shorter than this and barely moved: a tap. */
const TAP_MS = 300;
/** Held this still for this long, the marker, tape, fluid or eraser starts a sweep from the ring. */
const HOLD_MS = 320;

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
    this.aim = null;       // a finger on the desk with a tool in hand: where it pressed, how long ago
    this.side = false;     // the pencil held flat: shading, and rubbings
    this.holdT = 0;
    this.holdMs = HOLD_MS;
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
    const x = e.clientX, y = e.clientY, touch = e.pointerType === 'touch';
    // A second finger while the first is working: ignore it.
    if (touch && (this.aim || this.stroke || this.redact || this.paint || this.ironing || this.lighting)) { e.preventDefault(); return true; }
    if (this.held === 'mug') {
      e.preventDefault();
      this.app.audio.ensure();
      // A finger: the mug rides above it until you let go.
      if (touch) { this.touchDown(e); return true; }
      // Set it down where you press (a finger has no hover, so the mug comes to it).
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
      if (touch) return this.touchDown(e);
      if (this.held === 'loupe' && this.app.camera.screenToPage && this.onSheet(x, y)) {
        // A click changes the magnification.
        this.loupe.mag = (this.loupe.mag + 1) % LOUPE_MAGS.length;
        this.ptr = { x, y };
        this.renderLoupe();
        return true;
      }
      // The lighter too: hold its flame to the sheet on show.
      if (this.held === 'lighter') { if (!this.startLighting(e, x, y)) this.putDown(); return true; }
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

  // ── a finger ────────────────────────────────────────────────────────
  /** How far above the fingertip the tool in hand works. Big things sit clear of the finger. */
  liftFor(tool = this.held) {
    if (tool === 'loupe') return Math.round(clamp(Math.min(innerWidth, innerHeight) * 0.3, 160, 260) / 2 + 26);
    if (tool === 'mug') return Math.round((this.mug?.r || 40) * 1.05 + 26);
    if (tool === 'stamp') return Math.max(LIFT, Math.round((this.stampH || 0) / 2 + 26));
    return LIFT;
  }

  /** The event as if the finger were at the ring. The tools only read the position and the id. */
  lifted(e) {
    const up = this.liftFor();
    return { pointerId: e.pointerId, pointerType: e.pointerType, clientX: e.clientX, clientY: e.clientY - up, buttons: e.buttons, preventDefault: () => e.preventDefault() };
  }

  /**
   * A finger pressed with a tool in hand. Pens and the iron work from the ring at once; the
   * marker, tape, fluid and eraser show what they'd take as you slide, and mark on release (hold
   * still first to sweep across more); the stamp and the mug go down where you let go.
   */
  touchDown(e) {
    const tool = this.held, L = this.lifted(e), x = L.clientX, y = L.clientY;
    this.aim = { id: e.pointerId, tool, fx: e.clientX, fy: e.clientY, t0: performance.now(), moved: 0, sweep: false };
    document.body.classList.add('aiming');
    this.ptr = { x, y };
    this.capture(e);
    if (tool === 'mug') { this.mug.x = x; this.mug.y = y; if (this.cup) { this.cup.lx = x; this.cup.ly = y; this.cup.lt = performance.now(); } this.draw(); return true; }
    if (tool === 'loupe') { this.renderLoupe(); this.draw(); return true; }
    if (tool === 'lighter') { if (!this.startLighting(L, x, y)) { this.endAim(); this.putDown(); } return true; }
    if (tool === 'iron') {
      if (this.app.viewCarbon || !(this.onSheet(x, y) || this.onSheet(e.clientX, e.clientY))) { this.endAim(); this.putDown(); return true; }
      this.startIron(L);
      return true;
    }
    const p = this.pagePoint(x, y);
    if (!p && !this.pagePoint(e.clientX, e.clientY)) { this.endAim(); this.putDown(); return true; }
    if (tool === 'stamp') { this.draw(); return true; }
    if (isDesk(tool)) { if (p) this.startStroke(L); else this.draw(); return true; } // the ring may still be above the sheet
    const q = p || this.clampToPage(x, y);
    if (tool === 'marker' || tool === 'tape') this.startRedact(L, q); else this.startPaint(L, q);
    (this.redact || this.paint).aim = true;
    this.armHold(x, y);
    return true;
  }

  /** The point on the sheet nearest (x, y). */
  clampToPage(x, y) {
    const pg = this.app.state.pages[this.app.state.page], q = this.app.camera.screenToPage(x, y);
    return { x: clamp(q.x, 0, pg.w), y: clamp(q.y, 0, pg.h) };
  }

  /** Held still at (x, y): when the time's up, the sweep starts from there. Moving starts the wait again. */
  armHold(x, y) {
    clearTimeout(this.holdT);
    const A = this.aim;
    if (!A) return;
    A.hx = x; A.hy = y;
    this.holdT = setTimeout(() => {
      const o = this.redact || this.paint;
      if (this.aim !== A || !o?.aim) return;
      o.aim = false;
      A.sweep = true;
      o.a = o.b;
      try { navigator.vibrate?.(8); } catch { /* */ }
      this.app.audio.lever();
      this.draw();
    }, this.holdMs);
  }

  endAim() {
    this.aim = null;
    clearTimeout(this.holdT);
    document.body.classList.remove('aiming');
  }

  /** The pencil on its point, or flat on its side. */
  setSide(side) {
    this.side = !!side;
    if (this.held !== 'pencil') this.pickUp('pencil', this.ptr?.x, this.ptr?.y);
    this.app.ui.hint(side
      ? 'On its side: shade over the paper and anything pressed into it stays white. On a backing sheet, that’s what was typed in front of it.'
      : 'The pencil’s point: draw on the paper.', 'props', side ? 5200 : 1800);
    this.app.toolrail?.sync();
  }

  /** The finger lifted (or the browser took it back). */
  touchUp(e, cancelled) {
    const A = this.aim;
    this.endAim();
    const tap = !cancelled && !A.sweep && performance.now() - A.t0 < TAP_MS && A.moved < 10;
    // A tap acts right under the finger: that's what you were looking at when you tapped.
    const f = tap ? this.pagePoint(A.fx, A.fy) : null;
    if (this.redact && this.redact.id === A.id) {
      if (f) { this.redact.a = this.redact.b = f; this.redact.bars = this.redactBars(f, f); }
      this.endRedact(cancelled);
    } else if (this.paint && this.paint.id === A.id) {
      if (f) { this.paint.a = this.paint.b = f; this.paint.spans = this.cellSpans(f, f); }
      this.endPaint(cancelled);
    } else if (this.ironing && this.ironing.id === A.id) this.endIron(cancelled);
    else if (this.stroke && this.stroke.id === A.id) this.endStroke(cancelled);
    else if (A.tool === 'stamp' && this.held === 'stamp' && !cancelled) {
      const p = f || (this.ptr && this.pagePoint(this.ptr.x, this.ptr.y));
      if (f) this.ptr = { x: A.fx, y: A.fy };
      if (p) this.pressStamp(p);
    } else if (A.tool === 'mug' && this.held === 'mug' && !cancelled) {
      if (f) { this.mug.x = A.fx; this.mug.y = A.fy; }
      const p = f || this.pagePoint(this.mug.x, this.mug.y);
      if (p && this.cup) this.setDown(this.cup, p, true); else this.putDown();
    } else if (A.tool === 'loupe' && this.held === 'loupe' && tap) {
      this.loupe.mag = (this.loupe.mag + 1) % LOUPE_MAGS.length;
      this.renderLoupe();
    }
    this.draw();
  }

  /** The ring the tool works at, and a faint line down to the finger holding it. */
  drawAim(c) {
    const A = this.aim, P = this.ptr;
    if (!A || !P || A.tool === 'mug' || A.tool === 'loupe') return;
    const s = this.s || 1, fx = A.lx ?? A.fx, fy = A.ly ?? A.fy;
    const working = !!this.stroke || !!this.ironing || A.sweep;
    c.save();
    c.lineCap = 'round';
    const d = Math.hypot(fx - P.x, fy - P.y);
    if (d > 30) {
      const ux = (fx - P.x) / d, uy = (fy - P.y) / d;
      c.strokeStyle = 'rgba(255,248,236,0.35)';
      c.lineWidth = 1.5;
      c.setLineDash([2, 4]);
      c.beginPath(); c.moveTo(P.x + ux * 14, P.y + uy * 14); c.lineTo(fx - ux * 22, fy - uy * 22); c.stroke();
      c.setLineDash([]);
    }
    const r = (working ? 7 : 11) * Math.max(0.8, s);
    for (const [w, col] of [[4, 'rgba(20,12,6,0.45)'], [1.8, working ? 'rgba(226,177,60,0.95)' : 'rgba(255,248,236,0.95)']]) {
      c.strokeStyle = col; c.lineWidth = w;
      c.beginPath(); c.arc(P.x, P.y, r, 0, TAU); c.stroke();
    }
    c.restore();
  }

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
    const RING = 'it works at the ring above your finger.';
    const what = !HAS_KEYBOARD ? {
      stamp: 'Tap the paper to stamp, or press and slide to aim it first.',
      marker: `Tap a word to black it out. Or press, hold still a moment, and drag across the text: ${RING}`,
      fluid: `Tap a letter to paint it out. Or press, hold still a moment, and drag along a word: ${RING} Let it dry before you type on it.`,
      eraser: `Tap a letter to rub it out. Or press, hold still a moment, and drag along a word: ${RING} A faint ghost stays.`,
      mug: 'Slide it over the paper and let go to leave a ring. Rush it and it spills.',
      loupe: 'Slide it over the paper: it floats above your finger. Tap to change the magnification.',
      iron: 'Press it on a creased sheet and run it over the paper, or just tap. Each pass flattens it a little more; it never goes quite flat.',
      lighter: 'Press and hold the flame to the sheet until it catches. Burnt is gone for good, but the ribbon keeps every letter (and a backing sheet, the dents).',
      pencil: this.side ? `Shade over the paper with the side of the lead: anything pressed into it stays white. On a backing sheet, that's what was typed in front of it. ${RING}` : undefined,
    }[id === 'tape' ? 'marker' : id] ?? 'Draw on the paper: the tip is at the ring above your finger.'
      : id === 'stamp' ? 'Click the paper to stamp.'
      : id === 'marker' || id === 'tape' ? `Drag across the text to black it out, or ${click} a word.`
      : id === 'mug' ? `Set it down on the paper with a ${click} to leave a ring. Rush it and it spills.`
      : id === 'fluid' ? `${click[0].toUpperCase() + click.slice(1)} a letter or drag along a word to paint it out. Let it dry before you type on it.`
      : id === 'eraser' ? `Rub out a letter through the shield with a ${click}, or drag along a word. A faint ghost stays.`
      : id === 'loupe' ? `Move it over the paper. ${HAS_KEYBOARD ? 'Click' : 'Tap'} to change the magnification.`
      : id === 'iron' ? `Press it on a creased sheet and run it over the paper, or just ${click}. Each pass flattens it a little more; it never goes quite flat.`
      : id === 'lighter' ? 'Hold the flame to the sheet until it catches. Burnt is gone for good, but the ribbon keeps every letter (and a backing sheet, the dents).'
      : id === 'pencil' && this.side ? 'Shade over the paper with the side of the lead: anything pressed into it stays white. On a backing sheet, that’s what was typed in front of it. Alt+Shift+P puts it back on its point.'
      : 'Draw on the paper.';
    this.app.ui.hint(`${what} ${off}`, 'props', HAS_KEYBOARD ? 4500 : 7000);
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
    if (this.aim) this.endAim();
    this.lighting = null;
    if (this.held === 'pencil') this.side = false;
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
    const c = this.carry;
    if (c && e.pointerId === c.id) { const now = performance.now(); this.carryTo(c, e.clientX - c.dx, e.clientY - c.dy, now, e.clientX, e.clientY); return; }
    const A = this.aim;
    if (A && e.pointerId === A.id) {
      A.moved = Math.max(A.moved, Math.hypot(e.clientX - A.fx, e.clientY - A.fy));
      A.lx = e.clientX; A.ly = e.clientY;
      e = this.lifted(e);
      const o = this.redact || this.paint;
      if (o?.aim && Math.hypot(e.clientX - A.hx, e.clientY - A.hy) > 6) this.armHold(e.clientX, e.clientY);
      // A pen whose ring started above the sheet starts writing when the ring gets onto it.
      if (isDesk(A.tool) && !this.stroke && this.pagePoint(e.clientX, e.clientY)) { this.startStroke(e); return; }
    } else if (e.pointerType === 'touch' && this.held) return; // some other finger (the desk being moved)
    const x = e.clientX, y = e.clientY, now = performance.now();
    if (this.lighting && e.pointerId === this.lighting.id) {
      this.ptr = { x, y };
      if (Math.hypot(x - this.lighting.x, y - this.lighting.y) > 18) this.stopLighting();
      return;
    }
    if (this.held === 'mug' && this.cup) { this.ptr = { x, y }; this.carryTo(this.cup, x, y, now); return; }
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
    if (this.lighting && e.pointerId === this.lighting.id) { this.stopLighting(); if (this.aim?.id === e.pointerId) this.endAim(); return; }
    if (this.aim && e.pointerId === this.aim.id) { this.touchUp(e, cancelled); return; }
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
      // A lighter's flame never keeps still; held to the paper, it's catching.
      if (this.held === 'lighter') { busy = true; this.checkLighting(now); }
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
    if (this.aim) this.drawAim(c);
    if (this.redact) this.drawRedactPreview(c, this.redact);
    if (this.paint) this.drawPaintPreview(c, this.paint);
    if (this.held === 'stamp') this.drawHeldStamp(c, now);
    else if (this.held === 'eraser') { if (this.ptr) this.drawShield(c, this.ptr.x, this.ptr.y, !!this.paint); }
    else if (this.held === 'iron') { if (this.ptr) this.drawIron(c, this.ptr.x, this.ptr.y, !!this.ironing, now); }
    else if (this.held === 'lighter') { if (this.ptr) this.drawLighter(c, this.ptr.x, this.ptr.y, now, true); }
    else if (this.held && this.held !== 'tape' && this.held !== 'mug' && this.held !== 'loupe' && this.held !== 'lighter' && this.ptr) this.drawHeld(c, this.held, this.ptr.x, this.ptr.y, !!this.stroke || !!this.redact || !!this.paint);
  }

  toolShadow(c, x, y, a, len, w, ox, oy, blur) {
    const s = this.s;
    c.save();
    const d = shadowOffset(Math.hypot(ox, oy));
    c.translate(x + d.x * s, y + d.y * s);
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
Object.assign(Props.prototype, IronTool, RedactionTools, CorrectionTools, LoupeTool, MugTool, PenTools, LighterTool);
