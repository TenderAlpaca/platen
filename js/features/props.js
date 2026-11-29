// Things to use on the paper: a pencil, a fountain pen, a black marker,
// redaction tape, rubber stamps and a mug of coffee. They come from the tool
// rail on the right; with "A mug and pens on the desk" on, the mug, pencil
// and pen also sit beside the paper (screen space) and can be picked up there. What they
// leave on the paper — rings, drops, a splash, lines, blots, inky thumbprints —
// goes into the document like a keystroke, so it replays, exports and undoes.

import { clamp } from '../util.js';
import { fontSizeFor } from '../profiles.js';
import { stampPreview } from '../render/marks.js';
import { pitchOf, HALF_PT } from '../model.js';
import { paintPaper } from '../render/paper.js';
import { drawMarksRange } from '../render/page.js';
import { canIron } from '../render/fold.js';

const TAU = Math.PI * 2;
const HOT_MS = 6 * 60 * 1000; // steam for the first few minutes
const HELD_ANGLE = 2.2;       // a right hand: tip down-left, the end up-right
const HAS_KEYBOARD = matchMedia('(hover: hover) and (pointer: fine)').matches;
const r1 = (v) => Math.round(v * 10) / 10;
const isDesk = (id) => id === 'pencil' || id === 'pen';
/** Tools that work along the typed letters: a click takes one letter, a drag runs along them. */
const isCellTool = (id) => id === 'fluid' || id === 'eraser';
const LOUPE_MAGS = [3, 6, 12];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** Today, the way a date stamp prints it: 27 NOV 2026. */
export function stampDate(d = new Date()) { return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; }
const resolveLines = (lines) => lines.map((l) => (l === '@date' ? stampDate() : l));
const seed = () => (Math.random() * 4294967296) >>> 0;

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
  }

  moveIron(x, y, now) {
    const I = this.ironing;
    const step = Math.hypot(x - I.lx, y - I.ly);
    I.dist += step;
    I.lx = x; I.ly = y;
    this.ptr = { x, y };
    if (step > 2 && this.puffs.length < 24 && Math.random() < 0.3) this.puffs.push({ x, y, t: now, dx: (Math.random() - 0.5) * 20 });
    this.drawSoon();
    if (I.dist > 1400 * (this.s || 1)) this.commitIron(); // a good long run: that's a pass
  }

  /** At most one redraw a frame while the iron is dragged (pointer events can outrun the screen). */
  drawSoon() {
    if (this.drawQueued) return;
    this.drawQueued = true;
    requestAnimationFrame((t) => { this.drawQueued = false; this.draw(t); });
  }

  endIron(cancelled) {
    const I = this.ironing;
    if (!I) return;
    if (cancelled) { this.ironing = null; this.draw(); return; }
    if (I.dist < 160 * (this.s || 1) && !this.app.reducedMotion) { this.autoIron(I); return; }
    if (I.dist >= 160 * (this.s || 1)) this.commitIron();
    this.ironing = null;
    this.draw();
  }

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
  }

  commitIron() {
    const I = this.ironing, app = this.app;
    if (!I || I.done) return;
    I.done = true;
    app.append({ t: app.docT(), k: 'iron', page: I.page });
    const pg = app.state.pages[I.page];
    const n = pg.marks.filter((m) => m.k === 'ir').length;
    app.ui.hint(n === 1 ? 'Ironed. Another pass flattens it more.' : n < 4 ? 'Flatter still.' : 'As flat as it will go: the creases stay.', 'props', 2200);
  }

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
    c.translate(lift * 0.7 * s, lift * s);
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
  }

  // ── stamps ──────────────────────────────────────────────────────────
  rollStamp() { this.nextStamp = { a: Math.round((Math.random() - 0.5) * 0.15 * 1000) / 1000, seed: seed() }; }

  pressStamp(p) {
    const sp = this.stampSpec;
    this.mark({ k: 'stamp', st: sp.st, lines: resolveLines(sp.lines), c: sp.c, x: r1(p.x), y: r1(p.y), a: this.nextStamp.a, sz: sp.sz ?? 1, seed: this.nextStamp.seed });
    this.app.audio.stamp();
    this.rollStamp();
    this.pressAt = performance.now();
    this.draw();
    this.tick();
  }

  // ── redaction ───────────────────────────────────────────────────────
  startRedact(e, p) {
    this.redact = { id: e.pointerId, tool: this.held, a: p, b: p, lx: e.clientX, ly: e.clientY, lt: performance.now(),
      sound: this.held === 'marker' ? this.app.audio.scribble('marker') : null };
    this.redact.bars = this.redactBars(p, p);
    this.capture(e);
    this.draw();
  }

  moveRedact(x, y, now) {
    const R = this.redact, pg = this.app.state.pages[this.app.state.page];
    const q = this.app.camera.screenToPage(x, y);
    R.b = { x: clamp(q.x, 0, pg.w), y: clamp(q.y, 0, pg.h) };
    R.bars = this.redactBars(R.a, R.b);
    R.sound?.move(Math.hypot(x - R.lx, y - R.ly) / Math.max(1, now - R.lt));
    R.lx = x; R.ly = y; R.lt = now;
    this.ptr = { x, y };
    this.draw();
  }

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
  }

  // ── correction fluid and the eraser ───────────────────────────────
  startPaint(e, p) {
    const tool = this.held;
    this.paint = { id: e.pointerId, tool, a: p, b: p, lx: e.clientX, ly: e.clientY, lt: performance.now(),
      sound: tool === 'eraser' ? this.app.audio.scribble('eraser') : null };
    this.paint.spans = this.cellSpans(p, p);
    this.capture(e);
    this.draw();
  }

  movePaint(x, y, now) {
    const P = this.paint, pg = this.app.state.pages[this.app.state.page];
    const q = this.app.camera.screenToPage(x, y);
    P.b = { x: clamp(q.x, 0, pg.w), y: clamp(q.y, 0, pg.h) };
    P.spans = this.cellSpans(P.a, P.b);
    P.sound?.move(Math.hypot(x - P.lx, y - P.ly) / Math.max(1, now - P.lt));
    P.lx = x; P.ly = y; P.lt = now;
    this.ptr = { x, y };
    this.draw();
  }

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
  }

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
  }

  drawPaintPreview(c, P) {
    const cam = this.app.camera;
    c.save();
    for (const [x0, x1, y] of P.spans) {
      const a = cam.pageToScreen(x0 - 0.5, y - 10.4), b = cam.pageToScreen(x1 + 0.5, y + 3.2);
      if (P.tool === 'fluid') {
        c.fillStyle = 'rgba(252,251,246,0.93)';
        c.beginPath(); c.roundRect(a.x, a.y, b.x - a.x, b.y - a.y, (b.y - a.y) * 0.4); c.fill();
      } else {
        c.fillStyle = 'rgba(236,231,220,0.55)';
        c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      }
    }
    c.restore();
  }

  // ── the loupe ───────────────────────────────────────────────────────
  onSheet(x, y) {
    const pg = this.app.surface?.pg;
    if (!pg) return false;
    const p = this.app.camera.screenToPage(x, y);
    return p.x >= 0 && p.y >= 0 && p.x <= pg.w && p.y <= pg.h;
  }

  showLoupe(on) {
    const L = this.loupe;
    if (!L.el) return;
    L.el.hidden = !on;
    if (on && this.ptr) this.renderLoupe();
  }

  /** Paper and type under the pointer, magnified, drawn fresh at the lens's own resolution. */
  renderLoupe() {
    const L = this.loupe;
    if (L.raf || !L.el) return;
    L.raf = requestAnimationFrame(() => {
      L.raf = 0;
      if (this.held !== 'loupe' || !this.ptr) return;
      const app = this.app, pg = app.surface.pg, cam = app.camera;
      const D = Math.round(clamp(Math.min(innerWidth, innerHeight) * 0.3, 160, 260));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const el = L.el;
      if (el.width !== D * dpr) { el.width = el.height = D * dpr; el.style.width = el.style.height = `${D}px`; }
      const { x, y } = this.ptr;
      el.style.transform = `translate(${x - D / 2}px, ${y - D / 2}px)`;
      const mag = LOUPE_MAGS[L.mag];
      el.dataset.mag = `${mag}×`;
      const g = el.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#17130f';
      g.fillRect(0, 0, el.width, el.height);
      if (!pg) return;
      const scale = Math.min(128, cam.k * mag * dpr);
      const p = cam.screenToPage(x, y);
      const half = (D * dpr) / 2 / scale;
      const r = { x: Math.max(0, p.x - half), y: Math.max(0, p.y - half) };
      r.w = Math.min(pg.w, p.x + half) - r.x; r.h = Math.min(pg.h, p.y + half) - r.y;
      if (r.w > 0 && r.h > 0) {
        g.save();
        g.setTransform(scale, 0, 0, scale, (D * dpr) / 2 - p.x * scale, (D * dpr) / 2 - p.y * scale);
        g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip();
        const opts = app.surface.opts || {};
        paintPaper(g, pg, r, scale, opts.carbon ? 'onion' : pg.paper);
        if (opts.carbon) app.ink.carbonHandling(g, pg);
        drawMarksRange(app.ink, g, pg, scale, 0, pg.marks.length, opts, r);
        g.restore();
      }
      // The glass: darker towards the rim, a highlight up top.
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const v = g.createRadialGradient(D / 2, D / 2, D * 0.3, D / 2, D / 2, D / 2);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(20,14,8,0.32)');
      g.fillStyle = v;
      g.fillRect(0, 0, D, D);
      const hl = g.createLinearGradient(0, 0, 0, D * 0.5);
      hl.addColorStop(0, 'rgba(255,255,255,0.16)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = hl;
      g.beginPath(); g.ellipse(D * 0.42, D * 0.2, D * 0.3, D * 0.12, -0.35, 0, TAU); g.fill();
    });
  }

  /** Something new on the paper while the loupe is over it. */
  refreshLoupe() { if (this.held === 'loupe') this.renderLoupe(); }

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

  drawRedactPreview(c, R) {
    const cam = this.app.camera;
    c.save();
    c.fillStyle = R.tool === 'tape' ? 'rgba(14,14,16,0.96)' : 'rgba(16,17,22,0.86)';
    for (const [x0, y0, x1, y1] of R.bars) {
      const a = cam.pageToScreen(x0, y0), b = cam.pageToScreen(x1, y1);
      c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    }
    c.restore();
  }

  /** The stamp in your hand: a faint image of exactly what will print, tilted as it will land. */
  drawHeldStamp(c, now) {
    if (!this.ptr || !this.stampSpec) return;
    const k = this.app.camera.k;
    const since = now - this.pressAt;
    const fade = since < 200 ? since / 200 : 1;
    if (fade <= 0) return;
    const pv = stampPreview({ ...this.stampSpec, lines: resolveLines(this.stampSpec.lines), seed: this.nextStamp.seed }, Math.min(6, k * this.dpr));
    const w = pv.W * k, h = pv.H * k;
    c.save();
    c.translate(this.ptr.x, this.ptr.y);
    c.rotate(this.nextStamp.a);
    c.shadowColor = 'rgba(20,12,6,0.35)';
    c.shadowBlur = 10 * (this.s || 1);
    c.shadowOffsetX = 6 * (this.s || 1); c.shadowOffsetY = 9 * (this.s || 1);
    c.globalAlpha = 0.5 * fade;
    c.drawImage(pv.canvas, -w / 2, -h / 2, w, h);
    c.restore();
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
  }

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
    c.shadowColor = 'rgba(14,8,2,0.45)'; c.shadowBlur = 8 * s; c.shadowOffsetX = 3 * s; c.shadowOffsetY = 5 * s;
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
    c.shadowColor = 'rgba(14,8,2,0.4)'; c.shadowBlur = 6 * s; c.shadowOffsetX = 3 * s; c.shadowOffsetY = 4 * s;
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
  }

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
