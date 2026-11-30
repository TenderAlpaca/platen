// The typewriter around the paper: platen and knobs, paper bail and return lever (they travel with
// the carriage), the ribbon and type guide, and below the print line the machine's own body and
// keyboard, in each model's colours. Keys go down as you type, and you can type by clicking them.
// It steps aside when you look around the page, hold a tool, or zoom far in.
//
// Drawn in points relative to the print point, scaled by the camera, on a canvas between the paper
// and the lamp (so the light falls on it too). The body is cached; the moving parts are drawn live.

import { clamp, easeInOutCubic, makeCanvas } from '../util.js';
import { machineById, travels } from '../profiles.js';

// ── geometry, in points below (+) or above (−) the print line ─────────────────────────────────────
const BAIL_Y = -46;
const PLATEN_TOP = -30, PLATEN_BOT = 15;
const EXT = 44;          // platen beyond the paper, each side
const OPEN_TOP = 15;     // the opening into the machine (ribbon, typebars at rest)
const GAP = 38;          // top of the cover
const COVER_BOT = 100;   // the keyboard starts here
const ROW_Y = [118, 150, 182, 214];
const SPACE_Y = 243;
const BODY_BOT = 262;
const P = 44;            // key pitch

/** How each machine looks. keys: round (glass-top, metal rim), square, sculpted, flat. */
const LOOKS = {
  underwood: { body: '#151413', finish: 'gloss', trim: '#b8954a', keys: 'round', cap: '#1a1918', legend: '#efe9da', rim: 'nickel', knob: '#141312', spools: 'open', hub: '#b9b6ad', layout: 'qwerty', lever: true, open: true },
  olivetti: { body: '#9fb4ad', finish: 'satin', keys: 'square', cap: '#46494a', legend: '#eeebe3', knob: '#3c3f40', spools: 'lid', layout: 'qwerty', lever: true },
  hermes: { body: '#a9c9b9', finish: 'satin', keys: 'square', cap: '#d3ddd4', legend: '#27302b', knob: '#56635c', spools: 'lid', layout: 'qwerty', lever: true },
  selectric: { body: '#2f5d8a', finish: 'satin', keys: 'sculpted', cap: '#2a2c30', legend: '#eeeeea', knob: '#1d1e21', spools: 'none', layout: 'qwerty', ret: true, accent: '#3f78b0' },
  brother: { body: '#ddd0ae', finish: 'plastic', keys: 'square', cap: '#5a4634', legend: '#f3ecdc', knob: '#4b3a2a', spools: 'lid', layout: 'qwerty', lever: true },
  olympia: { body: '#cfc6b3', finish: 'satin', keys: 'square', cap: '#4a4946', legend: '#f1ede4', knob: '#3a3937', spools: 'lid', layout: 'hu', lever: true },
  sg1: { body: '#59645d', finish: 'crinkle', keys: 'square', cap: '#272725', legend: '#ece8dd', knob: '#1f1f1e', spools: 'open', hub: '#b8b8b2', layout: 'qwerty', lever: true },
  executive: { body: '#7b8287', finish: 'satin', keys: 'sculpted', cap: '#cfccc4', legend: '#2a2a2a', knob: '#3b3e41', spools: 'none', layout: 'qwerty', ret: true },
  lettera82: { body: '#a8a69f', finish: 'plastic', keys: 'square', cap: '#55524d', legend: '#f0ede6', knob: '#45433f', spools: 'lid', layout: 'qwerty', lever: true },
  royalclassic: { body: '#21343d', finish: 'gloss', keys: 'round', cap: '#161616', legend: '#f2f0ea', rim: 'chrome', knob: '#141414', spools: 'lid', layout: 'qwerty', lever: true },
  nakajima: { body: '#2a2b2e', finish: 'plastic', keys: 'flat', cap: '#3a3b3f', legend: '#e9e9e6', knob: '#1c1d1f', spools: 'none', layout: 'qwerty', ret: true },
  swintec: { body: 'rgba(196,214,224,0.42)', finish: 'clear', keys: 'flat', cap: '#d4dfe4', legend: '#22272a', knob: '#9fb0b8', spools: 'none', layout: 'qwerty', ret: true },
  sholes: { body: '#14120f', finish: 'gloss', trim: '#c49a4c', keys: 'round', cap: '#f1ebdc', legend: '#1c1a17', rim: 'brass', knob: '#14120f', spools: 'open', hub: '#c49a4c', layout: 'sholes', lever: false, open: true },
  hammond: { body: '#17150f', finish: 'gloss', trim: '#a88d55', keys: 'round', cap: '#1b1a18', legend: '#ece6d6', rim: 'nickel', knob: '#141310', spools: 'open', hub: '#b5b2a8', layout: 'qwerty', curve: 1 },
  noiseless: { body: '#1d1b19', finish: 'crinkle', keys: 'round', cap: '#1c1b1a', legend: '#ede8dc', rim: 'chrome', knob: '#161514', spools: 'lid', layout: 'qwerty', lever: true },
  valentine: { body: '#c4242c', finish: 'gloss', keys: 'square', cap: '#1b1b1b', legend: '#f4f1ea', knob: '#c4242c', spools: 'open', hub: '#f39a1e', bigHub: true, layout: 'qwerty', lever: true, rail: true },
  adler: { body: '#161514', finish: 'gloss', trim: '#b49a62', keys: 'round', cap: '#1b1a19', legend: '#efe9da', rim: 'nickel', knob: '#141312', spools: 'open', hub: '#b9b6ad', layout: 'qwertz', lever: true },
};
const DEFAULT_LOOK = LOOKS.olivetti;

// Keyboards: rows of keys, each a character or a [name, label, width] special key.
const BS = ['back', '⌫', 1.3], TAB = ['tab', 'TAB', 1.35], LOCK = ['lock', 'LOCK', 1.25], SHIFT = ['shift', 'SHIFT', 1.55], RET = ['enter', '↵', 1.5];
const LAYOUTS = {
  qwerty: [['1234567890-', BS], [TAB, 'qwertyuiop½'], [LOCK, "asdfghjkl;'", RET], [SHIFT, 'zxcvbnm,./', SHIFT]],
  qwertz: [['1234567890ß', BS], [TAB, 'qwertzuiopü'], [LOCK, 'asdfghjklöä', RET], [SHIFT, 'yxcvbnm,.-', SHIFT]],
  hu: [['0123456789ö', BS], [TAB, 'qwertzuiopő'], [LOCK, 'asdfghjkléá', RET], [SHIFT, 'íyxcvbnm,.-', SHIFT]],
  // The 1874 keyboard, capitals only.
  sholes: [['23456789-,'], ['qwe.tyiuop'], ['zsdfghjklm'], ['axcvbn?;r']],
};
// Shifted characters, to the key they're on.
const SHIFTED = { '!': '1', '"': '2', '#': '3', '$': '4', '%': '5', '¢': '6', '&': '7', '*': '8', '(': '9', ')': '0', _: '-', '?': '/', ':': ';', '<': ',', '>': '.', '@': '½', '¼': '½', '+': '=', '=': '-' };

const KEY_DOWN_MS = 70, KEY_UP_MS = 110;

export class MachineView {
  constructor(app, canvas) {
    this.app = app;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.v = 0;              // shown 0..1
    this.target = 0;
    this.lastT = performance.now();
    this.presses = new Map(); // key id -> time pressed
    this.shiftLatch = false;
    this.leverAt = -1e9;
    this.sig = '';
    this.bodyCache = null;
    this.sprites = new Map();
    this.spriteKey = '';
    this.keys = [];          // laid-out keys for hit tests (pt, body-relative)
    this.clipY = null;
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.dpr = dpr;
    this.canvas.width = Math.round(innerWidth * dpr);
    this.canvas.height = Math.round(innerHeight * dpr);
    this.canvas.style.width = innerWidth + 'px';
    this.canvas.style.height = innerHeight + 'px';
    this.sig = '';
  }

  get look() { return LOOKS[this.app.state?.m] || DEFAULT_LOOK; }

  /** Should the machine be on screen right now? */
  wanted() {
    const app = this.app, S = app.state;
    if (!S || S.page < 0 || app.loading) return 0;
    if (app.prefs?.look?.machine === false) return 0;
    if (app.viewPage !== S.page || app.viewCarbon || app.replay?.open || app.burning) return 0;
    // Looking around the page: out of the way. On the way back to the carriage it comes straight back.
    if (app.camera.isLooking() && !app.camera.tweens.look) return 0;
    const held = app.props?.held;
    if (held && held !== 'loupe') return 0;
    // Zoomed far in it would fill the screen: it steps away (never half there, see-through).
    return app.camera.zoom > 3.5 ? 0 : 1;
  }

  /** A key went down (a typed character, ' ', '\b', '\n' or '\t'). */
  press(ch) {
    const now = performance.now();
    if (ch === '\n') {
      if (this.look.lever && !travels(machineById(this.app.state.m))) { this.leverAt = now; return; }
      this.presses.set('enter', now); return;
    }
    if (ch === ' ') { this.presses.set('space', now); return; }
    if (ch === '\b') { this.presses.set('back', now); return; }
    if (ch === '\t') { this.presses.set('tab', now); return; }
    const lower = ch.toLowerCase();
    let id = this.charKey(lower);
    let shift = ch !== lower;
    if (!id && SHIFTED[ch]) { id = this.charKey(SHIFTED[ch]); shift = true; }
    if (!id) return;
    this.presses.set(id, now);
    if (shift && this.look.layout !== 'sholes') this.presses.set('shift', now);
  }

  charKey(c) {
    const rows = LAYOUTS[this.look.layout] || LAYOUTS.qwerty;
    for (const row of rows) for (const part of row) if (typeof part === 'string' && part.includes(c)) return 'k:' + c;
    return null;
  }

  /** Clicked or tapped on a key: type it. Returns true if a key took the press. */
  down(e) {
    if (this.v < 0.98 || !this.frameInfo) return false;
    const { ox, oy, u, bx } = this.frameInfo;
    const px = (e.clientX - ox) / u - bx, py = (e.clientY - oy) / u;
    if (py < GAP || py > BODY_BOT + 6 || Math.abs(px) > this.bodyW / 2 + 10) return false;
    const key = this.keys.find((k) => Math.abs(px - k.x) <= k.w * P / 2 && Math.abs(py - k.y) <= 14);
    if (!key) return false;
    e.preventDefault();
    const app = this.app;
    app.audio.ensure();
    if (key.id === 'shift' || key.id === 'lock') {
      this.shiftLatch = !this.shiftLatch;
      this.presses.set(key.id, performance.now());
      this.sig = '';
    } else if (key.id === 'space') app.input.intent({ type: 'space' });
    else if (key.id === 'back') app.input.intent({ type: 'back' });
    else if (key.id === 'enter') app.input.intent({ type: 'enter' });
    else if (key.id === 'tab') app.input.intent({ type: 'tab' });
    else {
      let ch = key.ch;
      if (this.shiftLatch || this.look.layout === 'sholes') ch = ch.toUpperCase();
      this.shiftLatch = false;
      app.input.intent({ type: 'char', ch });
    }
    // A tap on a phone types without bringing its keyboard up.
    if (e.pointerType === 'mouse' || !app.touchKeys?.touch) app.input.focus();
    return true;
  }

  /** How far the typebars have pushed the ribbon up (0..1). */
  ribbonLift(now) {
    const h = this.app.hammer;
    let a = 0;
    for (const b of h.bars) {
      if (b.cancelled) continue;
      const t = now - b.start;
      if (t < 0) continue;
      let p;
      if (t < b.rise) p = t / b.rise;
      else if (t < b.rise + b.ret) p = 1 - (t - b.rise) / b.ret;
      else continue;
      a = Math.max(a, p);
    }
    if (h.element?.twist) a = Math.max(a, 0.9);
    return clamp((a - 0.2) / 0.6, 0, 1);
  }

  frame(now) {
    const dt = Math.min(0.06, (now - this.lastT) / 1000);
    this.lastT = now;
    const target = this.wanted();
    if (this.v !== target) {
      const step = dt / (this.app.reducedMotion ? 0.001 : 0.2);
      this.v = this.v < target ? Math.min(target, this.v + step) : Math.max(target, this.v - step);
    }
    const app = this.app, S = app.state;
    if (this.v <= 0.001) {
      if (this.shown !== false) { this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height); this.shown = false; this.sig = ''; this.setSlide(0, 0, 0); }
      this.clipY = null;
      this.frameInfo = null;
      // Out of sight and nothing moving: get ready for its return, so it doesn't stall then.
      if (S && S.page >= 0 && !app.loading && app.prefs?.look?.machine !== false) this.warmWhenIdle(now);
      return;
    }
    this.shown = true;
    const cam = app.camera, u = cam.k;
    // Drawn as the view will be once it's back at the carriage; while it's on its way back (or
    // sliding in) the canvas is just moved, which costs nothing.
    const lk = cam.look;
    const Oa = cam.strikeScreen();
    const O = { x: Oa.x - lk.x, y: Oa.y - lk.y };
    const pg = S.pages[S.page];
    const p0a = cam.pageToScreen(0, 0), p0 = { x: p0a.x - lk.x, y: p0a.y - lk.y };
    const prof = machineById(S.m);
    const e = easeInOutCubic(this.v);
    const slide = (1 - e) * 0.3 * BODY_BOT * u;
    // Coming and going is a move of the whole canvas (cheap); its picture only changes when the machine does.
    this.setSlide(e, lk.x, lk.y + slide);
    // Pressed keys still moving.
    let pressing = '';
    for (const [id, t] of this.presses) {
      if (now - t > KEY_DOWN_MS + KEY_UP_MS) { if (!(this.shiftLatch && (id === 'shift' || id === 'lock'))) this.presses.delete(id); }
      else pressing += `${id}${Math.round((now - t) / 8)},`;
    }
    const lift = this.ribbonLift(now);
    const lever = now - this.leverAt < 420 ? Math.round((now - this.leverAt) / 10) : -1;
    const L = app.ink.lightDir || { x: -0.2, y: -0.98 };
    // Settled in place: the paper below the platen has gone round it, so the desk shows there.
    const cover = this.v >= 0.999 && Math.abs(lk.x) < 0.5 && Math.abs(lk.y) < 0.5;
    const sig = [S.m, O.x.toFixed(1), O.y.toFixed(1), p0.x.toFixed(1), p0.y.toFixed(1), u.toFixed(4), pressing, lift.toFixed(2), lever,
      this.shiftLatch, L.x.toFixed(2), L.y.toFixed(2), pg.w, pg.h, innerWidth, innerHeight, cover, app.deskGen].join('|');
    const oy = Oa.y + slide;
    this.frameInfo = { ox: Oa.x, oy, u, bx: this.frameInfo?.bx ?? 0 };
    this.clipY = this.v > 0.5 ? oy + GAP * u : null;
    if (sig === this.sig) return;
    this.sig = sig;

    const ctx = this.ctx, dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // Body: fixed to the print point, or for machines whose element travels, to the page.
    const bx = travels(prof) ? (cam.pageToScreen(pg.w / 2, 0).x - Oa.x) / u : 0;
    const pl = (p0.x - O.x) / u, pr = pl + pg.w;
    const pt = (p0.y - O.y) / u, pb = pt + pg.h;
    this.bodyW = Math.max(pg.w + 110, 640);
    this.frameInfo.bx = bx;
    if (cover) this.coverPaper(ctx, O.y + PLATEN_BOT * u, p0.x, pg.w * u);
    ctx.setTransform(dpr * u, 0, 0, dpr * u, dpr * O.x, dpr * O.y);
    const look = this.look;

    // Below the print line first (the body), then the carriage over it.
    this.drawBody(ctx, bx, u, L, look, prof);
    this.drawOpening(ctx, bx, look, prof, lift, now);
    this.drawKeys(ctx, bx, u, look, now);
    this.drawCarriage(ctx, pl, pr, pt, pb, look, prof, L, now);
  }

  /** Fade and lower the whole canvas (compositor only: nothing is redrawn). */
  setSlide(e, dx, dy) {
    const op = e.toFixed(3), tf = Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 ? `translate3d(${dx.toFixed(1)}px,${dy.toFixed(1)}px,0)` : '';
    if (op !== this.op) { this.canvas.style.opacity = op; this.op = op; }
    if (tf !== this.tf) { this.canvas.style.transform = tf; this.tf = tf; }
  }

  /** Drawing scale for the caches: device pixels per point, in steps of √2 (rounded up), so zooming
   * a little, or the phone keyboard changing the zoom, reuses what's drawn instead of drawing it again. */
  cacheScale(u) { return Math.pow(2, Math.ceil(Math.log2(u * this.dpr) * 2 - 1e-6) / 2); }

  /** While hidden: once the view has been still a moment, build the caches for this zoom. */
  warmWhenIdle(now) {
    const cam = this.app.camera, u = cam.k;
    if (cam.zoom > 3) return; // zoomed in this far, it won't be coming back as it is
    const at = `${u.toFixed(4)}|${cam.tx?.toFixed(0)}|${cam.ty?.toFixed(0)}`;
    if (at !== this.idleAt) { this.idleAt = at; this.idleSince = now; return; }
    if (now - this.idleSince < 400) return;
    const S = this.app.state, pg = S.pages[S.page];
    if (!pg) return;
    this.bodyW = Math.max(pg.w + 110, 640);
    const look = this.look, prof = machineById(S.m), L = this.app.ink.lightDir || { x: -0.2, y: -0.98 };
    if (this.bodyFor(u, L, look, prof, true)) return; // one piece of work per frame
    this.spritesFor(u, look);
    for (const k of this.keys) if (!this.sprites.has(`${k.id}|false`)) { this.keySprite(k, look, false); return; }
  }

  /**
   * The paper below the platen, and its shadow, painted over with the desk itself (copied from the
   * desk's canvas). Masking the sheet instead (clip-path) made Safari draw a big zoomed sheet blurry,
   * or not at all.
   */
  coverPaper(ctx, top, left, width) {
    const desk = this.deskEl || (this.deskEl = document.getElementById('desk'));
    const W = innerWidth, H = innerHeight, m = 150;
    const x0 = Math.max(0, Math.floor(left - m)), x1 = Math.min(W, Math.ceil(left + width + m));
    const y0 = Math.max(0, Math.floor(top)), y1 = H;
    if (x1 <= x0 || y1 <= y0 || !desk.width) return;
    const s = desk.width / (parseFloat(desk.style.width) || W);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.drawImage(desk, x0 * s, y0 * s, (x1 - x0) * s, (y1 - y0) * s, x0, y0, x1 - x0, y1 - y0);
  }

  // ── the body (cached) ──────────────────────────────────────────────────────────────────────────
  /** The body, drawn once per machine, light and zoom step. Returns true if it had to draw it. */
  bodyFor(u, L, look, prof) {
    const W = this.bodyW;
    const m = 60; // margin for the shadow, pt
    const cw = W + 2 * m, ch = BODY_BOT - OPEN_TOP + m + 14;
    // Zoomed in, the cache is drawn coarser and scaled up (a phone can't hold a huge canvas).
    const sc = Math.min(this.cacheScale(u), Math.sqrt(4e6 / (cw * ch)), 6000 / cw);
    const key = [this.app.state.m, sc.toFixed(3), W, L.x.toFixed(2), L.y.toFixed(2)].join('|');
    if (this.bodyCache?.key === key) return false;
    const c = makeCanvas(Math.ceil(cw * sc), Math.ceil(ch * sc));
    const x = c.getContext('2d');
    x.setTransform(sc, 0, 0, sc, (W / 2 + m) * sc, -(OPEN_TOP - 8) * sc);
    paintBody(x, W, look, L, prof, sc);
    this.bodyCache = { key, c, ox: -(W / 2 + m), oy: OPEN_TOP - 8, w: cw, h: ch };
    return true;
  }

  drawBody(ctx, bx, u, L, look, prof) {
    this.bodyFor(u, L, look, prof);
    const B = this.bodyCache;
    ctx.drawImage(B.c, bx + B.ox, B.oy, B.w, B.h);
  }

  // ── the opening: typebars at rest, ribbon, type guide ─────────────────────────────────────────
  drawOpening(ctx, bx, look, prof, lift, now) {
    const S = this.app.state;
    const W = this.bodyW;
    const ex = travels(prof) ? 0 : 0; // the print point is x = 0 either way
    const blind = !!prof.mechanics.blindPt;
    // Ribbon across the opening, from spool to spool (a cartridge round the element on electrics).
    const span = prof.kind === 'typebar' || prof.kind === 'shuttle' ? W * 0.31 : 26;
    const cx = prof.kind === 'typebar' || prof.kind === 'shuttle' ? bx : ex;
    if (!blind) {
      const two = prof.ink.colors.includes('red') && !prof.ink.film;
      const top = 18, h = 8;
      ctx.save();
      if (prof.kind === 'element' || prof.kind === 'daisy') {
        // The cartridge.
        roundRect(ctx, cx - span - 10, 15, (span + 10) * 2, 18, 3);
        const g = ctx.createLinearGradient(0, 15, 0, 33);
        g.addColorStop(0, '#3a3b3f'); g.addColorStop(1, '#16171a');
        ctx.fillStyle = g; ctx.fill();
      }
      ctx.fillStyle = prof.ink.film ? '#0d0d10' : '#1d1c1f';
      ctx.fillRect(cx - span, top, span * 2, two ? h / 2 : h);
      if (two) { ctx.fillStyle = '#5e1c1a'; ctx.fillRect(cx - span, top + h / 2, span * 2, h / 2); }
      // Sheen along the ribbon.
      const sh = ctx.createLinearGradient(0, top, 0, top + h);
      sh.addColorStop(0, 'rgba(255,255,255,0.10)'); sh.addColorStop(0.4, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.25)');
      ctx.fillStyle = sh; ctx.fillRect(cx - span, top, span * 2, h);
      // Lifted into the path of the type.
      if (lift > 0) {
        const up = top - lift * (top + 9);
        ctx.beginPath();
        ctx.moveTo(-14, top); ctx.lineTo(-7.5, up); ctx.lineTo(7.5, up); ctx.lineTo(14, top); ctx.closePath();
        ctx.fillStyle = '#1d1c1f'; ctx.fill();
        if (two) { ctx.fillStyle = 'rgba(94,28,26,0.9)'; ctx.fillRect(-7.5, up + (top - up) * 0.5, 15, (top - up) * 0.5); }
      }
      ctx.restore();
    }
    // Type guide: a little chrome fork under the print point.
    if (prof.kind === 'typebar' && !blind) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#c9c7c1';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-5.5, 4.5); ctx.lineTo(-5.5, 11); ctx.quadraticCurveTo(-5.5, 13.5, -2.5, 13.5); ctx.lineTo(2.5, 13.5);
      ctx.quadraticCurveTo(5.5, 13.5, 5.5, 11); ctx.lineTo(5.5, 4.5);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(-4.8, 14.4); ctx.lineTo(4.8, 14.4); ctx.stroke();
      // Card fingers either side, a clear plastic scale between them.
      ctx.fillStyle = 'rgba(235,240,240,0.16)';
      roundRect(ctx, -34, 3.5, 68, 8, 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 0.4; ctx.stroke();
      ctx.strokeStyle = 'rgba(30,30,30,0.35)'; ctx.lineWidth = 0.35;
      for (let i = -6; i <= 6; i++) { if (!i) continue; ctx.beginPath(); ctx.moveTo(i * 5, 3.8); ctx.lineTo(i * 5, i % 2 ? 6 : 7.4); ctx.stroke(); }
      ctx.restore();
    }
  }

  // ── keys (live: they move) ─────────────────────────────────────────────────────────────────────
  layoutKeys(look) {
    const rows = LAYOUTS[look.layout] || LAYOUTS.qwerty;
    const keys = [];
    const stagger = [0, 0.3, 0.55, 0.85];
    rows.forEach((row, ri) => {
      const items = [];
      for (const part of row) {
        if (typeof part === 'string') for (const c of part) items.push({ id: 'k:' + c, ch: c, label: c.toUpperCase(), w: 1 });
        else {
          if (part[0] === 'enter' && !look.ret) continue;
          items.push({ id: part[0], label: part[1], w: part[2], special: true });
        }
      }
      const total = items.reduce((s, k) => s + k.w, 0);
      let x = -total * P / 2 + (stagger[ri] - 0.4) * P * 0.5;
      for (const k of items) {
        k.x = x + k.w * P / 2;
        k.y = ROW_Y[ri];
        x += k.w * P;
        keys.push(k);
      }
    });
    keys.push({ id: 'space', label: '', w: 7.2, x: 0, y: SPACE_Y, space: true });
    if (look.curve) {
      // The Hammond's keyboard is curved: the ends of each row are higher.
      const half = 6 * P;
      for (const k of keys) k.y -= 13 * look.curve * Math.min(1, (k.x / half) ** 2);
    }
    return keys;
  }

  spritesFor(u, look) {
    // Never more than 8 px a point: far zoomed in the machine has faded away anyway.
    const sc = Math.min(this.cacheScale(u), 8);
    const sk = `${this.app.state.m}|${sc.toFixed(3)}`;
    if (sk !== this.spriteKey) { this.sprites.clear(); this.spriteKey = sk; this.spriteScale = sc; this.keys = this.layoutKeys(look); }
  }

  drawKeys(ctx, bx, u, look, now) {
    this.spritesFor(u, look);
    // Keys not drawn yet are made a few at a time, so a new zoom never stalls a frame.
    let budget = 14;
    for (const k of this.keys) {
      const t = this.presses.get(k.id);
      let d = 0;
      if (t != null) {
        const a = now - t;
        d = a < KEY_DOWN_MS ? a / KEY_DOWN_MS : a < KEY_DOWN_MS + KEY_UP_MS ? 1 - (a - KEY_DOWN_MS) / KEY_UP_MS : 0;
        if (this.shiftLatch && (k.id === 'shift' || k.id === 'lock')) d = 1;
      } else if (this.shiftLatch && k.id === 'shift') d = 1;
      const down = d > 0.5;
      if (!this.sprites.has(`${k.id}|${down}`)) {
        if (budget-- <= 0) { this.sig = ''; continue; }
      }
      const sp = this.keySprite(k, look, down);
      ctx.drawImage(sp.c, bx + k.x + sp.ox, k.y + sp.oy + d * 3.2, sp.w, sp.h);
    }
  }

  keySprite(k, look, down) {
    const id = `${k.id}|${down}`;
    let s = this.sprites.get(id);
    if (s) return s;
    const w = (k.space ? k.w * P : Math.max(1, k.w) * P) + 8, h = 46;
    const sc = this.spriteScale;
    const c = makeCanvas(Math.ceil(w * sc), Math.ceil(h * sc));
    const x = c.getContext('2d');
    x.setTransform(sc, 0, 0, sc, (w / 2) * sc, 16 * sc);
    paintKey(x, k, look, down, sc);
    s = { c, ox: -w / 2, oy: -16, w, h };
    this.sprites.set(id, s);
    return s;
  }

  // ── the carriage: platen, knobs, bail, lever (they travel with the paper) ─────────────────────
  drawCarriage(ctx, pl, pr, pt, pb, look, prof, L, now) {
    const xl = pl - EXT, xr = pr + EXT;
    ctx.save();
    // Platen, except where the paper lies over it.
    ctx.beginPath();
    ctx.rect(xl, PLATEN_TOP, xr - xl, PLATEN_BOT - PLATEN_TOP);
    ctx.rect(pr, pt, pl - pr, pb - pt); // reversed: cut out the paper
    ctx.clip('evenodd');
    const g = ctx.createLinearGradient(0, PLATEN_TOP, 0, PLATEN_BOT);
    const lit = clamp(-L.y, 0, 1);
    g.addColorStop(0, '#1a1918');
    g.addColorStop(0.1, mix('#1a1918', '#5a5754', lit));
    g.addColorStop(0.22, '#2a2826');
    g.addColorStop(0.55, '#121110');
    g.addColorStop(0.85, '#0b0a0a');
    g.addColorStop(1, '#050505');
    ctx.fillStyle = g;
    ctx.fillRect(xl, PLATEN_TOP, xr - xl, PLATEN_BOT - PLATEN_TOP);
    // The paper's edge throws a little shadow on the rubber.
    const es = 4;
    for (const [x0, dir] of [[pl, -1], [pr, 1]]) {
      const gg = ctx.createLinearGradient(x0, 0, x0 + dir * es, 0);
      gg.addColorStop(0, 'rgba(0,0,0,0.45)'); gg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gg;
      ctx.fillRect(Math.min(x0, x0 + dir * es), PLATEN_TOP, es, PLATEN_BOT - PLATEN_TOP);
    }
    ctx.restore();

    // The paper turning away under the platen, darker as it goes.
    ctx.save();
    ctx.beginPath(); ctx.rect(pl, Math.max(pt, 2), pg(pr - pl), Math.max(0, Math.min(pb, PLATEN_BOT) - Math.max(pt, 2))); ctx.clip();
    const wg = ctx.createLinearGradient(0, 2, 0, PLATEN_BOT);
    wg.addColorStop(0, 'rgba(60,48,34,0)');
    wg.addColorStop(0.55, 'rgba(60,48,34,0.10)');
    wg.addColorStop(0.9, 'rgba(40,32,24,0.38)');
    wg.addColorStop(1, 'rgba(20,16,12,0.62)');
    ctx.fillStyle = wg;
    ctx.fillRect(pl, 2, pr - pl, PLATEN_BOT - 2);
    ctx.restore();
    // Where it disappears: a fine dark crease along the platen.
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(xl, PLATEN_BOT - 0.6, xr - xl, 1.2);

    // Carriage ends and knobs.
    const endCol = look.finish === 'clear' ? '#b9c6cc' : look.open ? '#1b1a19' : look.body;
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? xl - 9 : xr;
      ctx.save();
      roundRect(ctx, x0, -42, 9, 64, 2.5);
      const eg = ctx.createLinearGradient(x0, 0, x0 + 9, 0);
      eg.addColorStop(0, shade(endCol, side < 0 ? 0.25 : -0.2));
      eg.addColorStop(1, shade(endCol, side < 0 ? -0.2 : 0.2));
      ctx.fillStyle = eg; ctx.fill();
      ctx.restore();
      // Knob: a knurled cylinder end-on to us.
      const kx = side < 0 ? xl - 9 - 30 : xr + 9;
      drawKnob(ctx, kx, -31, 30, 56, look.knob, L);
    }
    // Paper bail: a chrome rod with two rubber rollers.
    const bl = xl + 3, br = xr - 3;
    ctx.save();
    ctx.strokeStyle = 'rgba(30,24,18,0.22)';
    ctx.lineWidth = 3.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(bl - L.x * 3, BAIL_Y - L.y * 3); ctx.lineTo(br - L.x * 3, BAIL_Y - L.y * 3); ctx.stroke();
    // Arms down to the carriage ends.
    ctx.lineWidth = 2.4; ctx.strokeStyle = '#8d8a84';
    ctx.beginPath(); ctx.moveTo(bl, BAIL_Y); ctx.lineTo(xl - 4, PLATEN_TOP - 6); ctx.moveTo(br, BAIL_Y); ctx.lineTo(xr + 4, PLATEN_TOP - 6); ctx.stroke();
    const rg = ctx.createLinearGradient(0, BAIL_Y - 1.7, 0, BAIL_Y + 1.7);
    rg.addColorStop(0, '#f4f3ef'); rg.addColorStop(0.35, '#c8c6c0'); rg.addColorStop(0.7, '#6d6a65'); rg.addColorStop(1, '#a9a6a0');
    ctx.fillStyle = rg;
    ctx.fillRect(bl, BAIL_Y - 1.7, br - bl, 3.4);
    for (const f of [0.22, 0.78]) {
      const rx = pl + (pr - pl) * f;
      roundRect(ctx, rx - 6, BAIL_Y - 3.6, 12, 7.2, 2.4);
      const rr = ctx.createLinearGradient(0, BAIL_Y - 3.6, 0, BAIL_Y + 3.6);
      rr.addColorStop(0, '#4a4745'); rr.addColorStop(0.3, '#232120'); rr.addColorStop(1, '#0b0a0a');
      ctx.fillStyle = rr; ctx.fill();
    }
    ctx.restore();
    // Return lever, on the left of the carriage.
    if (look.lever && !travels(prof)) {
      const t = (now - this.leverAt) / 420;
      const pull = t >= 0 && t < 1 ? Math.sin(Math.min(1, t * 2.2) * Math.PI) * (t < 0.45 ? 1 : 0.6) : 0;
      drawLever(ctx, xl - 6, -40, pull, L);
    }
  }
}

// ── painting helpers ───────────────────────────────────────────────────────────────────────────────
function pg(v) { return Math.max(0, v); }

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function parse(c) {
  if (c.startsWith('rgba')) { const m = c.match(/[\d.]+/g).map(Number); return m; }
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
}
function rgba([r, g, b, a = 1]) { return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`; }
/** Lighter (t > 0, towards white) or darker (t < 0, towards black). */
function shade(c, t) {
  const p = parse(c);
  const to = t > 0 ? 255 : 0, k = Math.abs(t);
  return rgba([p[0] + (to - p[0]) * k, p[1] + (to - p[1]) * k, p[2] + (to - p[2]) * k, p[3]]);
}
function mix(a, b, t) {
  const p = parse(a), q = parse(b);
  return rgba([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t, p[3] + (q[3] - p[3]) * t]);
}

function paintBody(x, W, look, L, prof, sc) {
  const body = look.body, clear = look.finish === 'clear';
  const hw = W / 2;
  // Shadow on the desk, away from the light.
  x.save();
  x.fillStyle = 'rgba(0,0,0,0.075)';
  const sx = -L.x * 18, sy = 14 - L.y * 12;
  for (let i = 9; i >= 0; i--) {
    const g = i * 2.6;
    roundRect(x, -hw - 4 + sx - g, GAP + 6 + sy - g, W + 8 + g * 2, BODY_BOT - GAP - 4 + g * 2, 26 + g);
    x.fill();
  }
  x.restore();

  // The machine's frame behind the opening (the carriage rides over it).
  x.save();
  roundRect(x, -hw + 22, OPEN_TOP - 0.5, W - 44, 7, 3);
  const fr = x.createLinearGradient(0, OPEN_TOP, 0, OPEN_TOP + 7);
  fr.addColorStop(0, shade(look.finish === 'clear' ? '#8c9aa1' : look.body, 0.1)); fr.addColorStop(1, shade(look.finish === 'clear' ? '#8c9aa1' : look.body, -0.35));
  x.fillStyle = fr; x.fill();
  x.restore();
  // The opening behind the cover: dark, with the typebars lying in their basket.
  x.save();
  roundRect(x, -hw + 34, OPEN_TOP - 1, W - 68, GAP - OPEN_TOP + 10, 6);
  const og = x.createLinearGradient(0, OPEN_TOP, 0, GAP + 8);
  og.addColorStop(0, '#0c0b0a'); og.addColorStop(1, '#19171500');
  x.fillStyle = '#0e0d0c'; x.fill();
  x.clip();
  if (prof.kind === 'typebar') {
    x.lineCap = 'round';
    const n = 44;
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1) * 2 - 1;
      const xb = f * (hw - 70), xt = f * (hw - 70) * 0.62;
      x.strokeStyle = i % 2 ? 'rgba(150,146,138,0.55)' : 'rgba(110,106,100,0.5)';
      x.lineWidth = 1.6;
      x.beginPath(); x.moveTo(xb, GAP + 6); x.lineTo(xt, OPEN_TOP + 7 + Math.abs(f) * 4); x.stroke();
      x.strokeStyle = 'rgba(255,255,255,0.18)'; x.lineWidth = 0.5;
      x.beginPath(); x.moveTo(xb - 0.5, GAP + 6); x.lineTo(xt - 0.5, OPEN_TOP + 7 + Math.abs(f) * 4); x.stroke();
    }
  } else {
    // A carrier rail.
    const rg = x.createLinearGradient(0, 27, 0, 32);
    rg.addColorStop(0, '#d8d6d0'); rg.addColorStop(0.5, '#7a7873'); rg.addColorStop(1, '#3a3936');
    x.fillStyle = rg; x.fillRect(-hw + 34, 27, W - 68, 5);
  }
  x.fillStyle = og; x.fillRect(-hw, OPEN_TOP, W, GAP - OPEN_TOP + 10);
  x.restore();

  // Body outline: the cover and the keyboard frame.
  const path = () => {
    x.beginPath();
    const r = 24, bw = hw * 1.035;
    x.moveTo(-hw + r, GAP);
    x.lineTo(hw - r, GAP);
    x.quadraticCurveTo(hw, GAP, hw + 1, GAP + r);
    x.lineTo(bw, BODY_BOT - 14);
    x.quadraticCurveTo(bw, BODY_BOT, bw - 14, BODY_BOT);
    x.lineTo(-bw + 14, BODY_BOT);
    x.quadraticCurveTo(-bw, BODY_BOT, -bw, BODY_BOT - 14);
    x.lineTo(-hw - 1, GAP + r);
    x.quadraticCurveTo(-hw, GAP, -hw + r, GAP);
    x.closePath();
  };
  if (clear) {
    // A clear case: the works show through.
    x.save(); path(); x.clip();
    x.fillStyle = 'rgba(40,46,50,0.55)'; x.fillRect(-hw * 1.1, GAP, W * 1.1, BODY_BOT - GAP);
    x.strokeStyle = 'rgba(190,196,198,0.5)'; x.lineWidth = 1.2;
    for (let i = -14; i <= 14; i++) { x.beginPath(); x.moveTo(i * hw / 15, GAP + 10); x.lineTo(i * hw / 18, COVER_BOT + 10); x.stroke(); }
    x.strokeStyle = 'rgba(210,180,90,0.45)'; x.lineWidth = 2;
    x.beginPath(); x.ellipse(-hw * 0.5, GAP + 40, 34, 14, 0, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.ellipse(hw * 0.5, GAP + 40, 34, 14, 0, 0, Math.PI * 2); x.stroke();
    x.restore();
  }
  x.save();
  path();
  const bg = x.createLinearGradient(0, GAP, 0, BODY_BOT);
  bg.addColorStop(0, shade(body, clear ? 0.2 : 0.16));
  bg.addColorStop(0.04, shade(body, clear ? 0.1 : 0.06));
  bg.addColorStop(0.3, body);
  bg.addColorStop(1, shade(body, -0.28));
  x.fillStyle = bg; x.fill();
  x.clip();
  // Light from the side brightens that side.
  const sg = x.createLinearGradient(-hw, 0, hw, 0);
  const side = clamp(-L.x, -1, 1);
  sg.addColorStop(0, `rgba(255,250,240,${clamp(0.12 * -side, 0, 0.12)})`);
  sg.addColorStop(0.5, 'rgba(255,250,240,0)');
  sg.addColorStop(1, `rgba(255,250,240,${clamp(0.12 * side, 0, 0.12)})`);
  x.fillStyle = sg; x.fillRect(-hw * 1.1, GAP, W * 1.1, BODY_BOT - GAP);
  // Rounded ends of the body.
  for (const s of [-1, 1]) {
    const eg = x.createLinearGradient(s * hw, 0, s * (hw - 40), 0);
    eg.addColorStop(0, 'rgba(0,0,0,0.32)'); eg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = eg; x.fillRect(s < 0 ? -hw * 1.1 : hw - 40, GAP, 40 + hw * 0.1, BODY_BOT - GAP);
  }
  // Finish.
  if (look.finish === 'crinkle') {
    const rng = mulberry(7);
    x.fillStyle = 'rgba(255,255,255,0.05)';
    for (let i = 0; i < 2600; i++) x.fillRect((rng() - 0.5) * W * 1.1, GAP + rng() * (BODY_BOT - GAP), 0.9, 0.9);
    x.fillStyle = 'rgba(0,0,0,0.12)';
    for (let i = 0; i < 2600; i++) x.fillRect((rng() - 0.5) * W * 1.1, GAP + rng() * (BODY_BOT - GAP), 0.9, 0.9);
  }
  if (look.finish === 'gloss' || look.finish === 'satin' || look.finish === 'clear') {
    // A soft reflection of the room across the cover.
    const k = look.finish === 'gloss' ? 0.16 : look.finish === 'clear' ? 0.22 : 0.07;
    const rg = x.createLinearGradient(0, GAP + 4, 0, GAP + 30);
    rg.addColorStop(0, `rgba(255,255,255,${k})`); rg.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = rg; x.fillRect(-hw * 0.82, GAP + 4, hw * 1.64, 26);
  }
  x.restore();
  // Top edge catches the light.
  x.save();
  x.strokeStyle = `rgba(255,252,244,${0.18 + 0.3 * clamp(-L.y, 0, 1)})`;
  x.lineWidth = 1.1;
  x.beginPath(); x.moveTo(-hw + 24, GAP + 0.6); x.lineTo(hw - 24, GAP + 0.6); x.stroke();
  x.restore();

  // Pinstripe trim on the black machines.
  if (look.trim) {
    x.save();
    x.strokeStyle = look.trim; x.globalAlpha = 0.8; x.lineWidth = 0.9;
    roundRect(x, -hw + 16, GAP + 10, W - 32, COVER_BOT - GAP - 16, 12); x.stroke();
    x.globalAlpha = 0.5; x.lineWidth = 0.5;
    roundRect(x, -hw + 19, GAP + 13, W - 38, COVER_BOT - GAP - 22, 10); x.stroke();
    x.restore();
  }

  // Ribbon spools.
  if (look.spools === 'open' || look.spools === 'lid') {
    for (const s of [-1, 1]) {
      const cx = s * W * 0.31, cy = GAP + 30;
      x.save();
      if (look.spools === 'open') {
        x.beginPath(); x.ellipse(cx, cy, 31, 19, 0, 0, Math.PI * 2);
        const cg = x.createLinearGradient(0, cy - 19, 0, cy + 19);
        cg.addColorStop(0, 'rgba(0,0,0,0.55)'); cg.addColorStop(1, 'rgba(0,0,0,0.25)');
        x.fillStyle = cg; x.fill();
        x.strokeStyle = 'rgba(255,255,255,0.14)'; x.lineWidth = 0.8; x.stroke();
        // Wound ribbon.
        x.beginPath(); x.ellipse(cx, cy + 1, 24, 14.5, 0, 0, Math.PI * 2);
        x.fillStyle = '#151416'; x.fill();
        x.strokeStyle = 'rgba(255,255,255,0.07)'; x.lineWidth = 0.4;
        for (let r = 8; r < 24; r += 2.2) { x.beginPath(); x.ellipse(cx, cy + 1, r, r * 0.6, 0, 0, Math.PI * 2); x.stroke(); }
        // Spool flange and hub.
        x.strokeStyle = 'rgba(200,198,190,0.55)'; x.lineWidth = 1;
        x.beginPath(); x.ellipse(cx, cy + 1, 25, 15.2, 0, 0, Math.PI * 2); x.stroke();
        const hr = look.bigHub ? 13 : 8;
        x.beginPath(); x.ellipse(cx, cy, hr, hr * 0.62, 0, 0, Math.PI * 2);
        const hg = x.createRadialGradient(cx - hr * 0.3, cy - hr * 0.3, 1, cx, cy, hr);
        hg.addColorStop(0, shade(look.hub || '#b9b6ad', 0.35)); hg.addColorStop(1, shade(look.hub || '#b9b6ad', -0.25));
        x.fillStyle = hg; x.fill();
      } else {
        // Under a round lid in the cover.
        x.beginPath(); x.ellipse(cx, cy, 30, 18, 0, 0, Math.PI * 2);
        const lg = x.createLinearGradient(0, cy - 18, 0, cy + 18);
        lg.addColorStop(0, shade(body, 0.12)); lg.addColorStop(1, shade(body, -0.12));
        x.fillStyle = lg; x.fill();
        x.strokeStyle = 'rgba(0,0,0,0.22)'; x.lineWidth = 0.9; x.stroke();
        x.beginPath(); x.ellipse(cx, cy - 0.8, 29, 17, 0, Math.PI * 1.05, Math.PI * 1.95);
        x.strokeStyle = 'rgba(255,255,255,0.25)'; x.lineWidth = 0.7; x.stroke();
      }
      x.restore();
    }
  }
  // A plain chrome strip across the front of the cover.
  if (!clear) {
    x.save();
    const mg = x.createLinearGradient(0, COVER_BOT - 9, 0, COVER_BOT - 5);
    mg.addColorStop(0, 'rgba(255,255,255,0.55)'); mg.addColorStop(1, 'rgba(90,88,84,0.6)');
    x.fillStyle = look.accent || mg;
    roundRect(x, -46, COVER_BOT - 9, 92, 3.4, 1.7); x.fill();
    x.restore();
  }

  // Keyboard well: the keys float over a dark recess.
  x.save();
  roundRect(x, -hw + 26, COVER_BOT, W - 52, BODY_BOT - COVER_BOT - (look.rail ? 16 : 10), 10);
  const kg = x.createLinearGradient(0, COVER_BOT, 0, BODY_BOT);
  kg.addColorStop(0, clear ? 'rgba(20,24,26,0.75)' : '#0d0c0b');
  kg.addColorStop(0.15, clear ? 'rgba(30,34,36,0.6)' : mix('#141312', body, 0.12));
  kg.addColorStop(1, clear ? 'rgba(40,44,46,0.5)' : mix('#1c1a18', body, 0.2));
  x.fillStyle = kg; x.fill();
  x.restore();
  // The front rail ahead of the space bar.
  x.save();
  const fy = BODY_BOT - (look.rail ? 14 : 8);
  roundRect(x, -hw * 1.02, fy, W * 1.02 * 1.0, BODY_BOT - fy, 5);
  const fg = x.createLinearGradient(0, fy, 0, BODY_BOT);
  fg.addColorStop(0, shade(body, 0.18)); fg.addColorStop(0.4, body); fg.addColorStop(1, shade(body, -0.35));
  x.fillStyle = fg; x.fill();
  x.restore();
}

function paintKey(x, k, look, down, sc) {
  const style = k.space ? (look.keys === 'round' ? 'bar' : look.keys) : look.keys;
  const cap = k.id === 'enter' || k.id === 'shift' || k.id === 'lock' ? (look.accent || look.cap) : look.cap;
  const w = k.space ? k.w * P - 6 : (k.special ? k.w * P - 8 : 0);
  // The stem, under the cap.
  x.fillStyle = 'rgba(0,0,0,0.6)';
  if (!k.space) x.fillRect(-1.6, 2, 3.2, 14);
  else { x.fillRect(-w * 0.3, 2, 3, 12); x.fillRect(w * 0.3 - 3, 2, 3, 12); }
  // Shadow under the cap.
  x.save();
  x.fillStyle = 'rgba(0,0,0,0.2)';
  for (let i = 3; i >= 0; i--) {
    const g = i * 0.9;
    if (style === 'round' && !k.special) { x.beginPath(); x.ellipse(1, 7.5, 13.5 + g, 9 + g, 0, 0, Math.PI * 2); x.fill(); }
    else { roundRect(x, -(w || 32) / 2 + 1 - g, -3 - g + 1.5, (w || 32) + g * 2, 22 + g * 2, 5 + g); x.fill(); }
  }
  x.restore();
  const dk = down ? -0.12 : 0;
  if (style === 'round' && !k.special) {
    // Metal rim, glass top.
    const rim = look.rim === 'brass' ? '#c9a45a' : look.rim === 'chrome' ? '#d8d8d6' : '#bdbab2';
    x.beginPath(); x.ellipse(0, 0, 13.5, 10.6, 0, 0, Math.PI * 2);
    const rg = x.createLinearGradient(0, -10.6, 0, 10.6);
    rg.addColorStop(0, shade(rim, 0.5)); rg.addColorStop(0.5, rim); rg.addColorStop(1, shade(rim, -0.45));
    x.fillStyle = rg; x.fill();
    x.beginPath(); x.ellipse(0, -0.4, 11.3, 8.7, 0, 0, Math.PI * 2);
    x.fillStyle = shade(cap, dk); x.fill();
    legend(x, k, look, 0, -0.2);
    // Glass.
    x.beginPath(); x.ellipse(0, -0.4, 11.3, 8.7, 0, 0, Math.PI * 2);
    const gg = x.createRadialGradient(-4, -5, 0.5, 0, 0, 12);
    gg.addColorStop(0, 'rgba(255,255,255,0.42)'); gg.addColorStop(0.35, 'rgba(255,255,255,0.08)'); gg.addColorStop(1, 'rgba(255,255,255,0.02)');
    x.fillStyle = gg; x.fill();
    return;
  }
  if (style === 'bar') {
    // A metal space bar.
    roundRect(x, -w / 2, -4, w, 9, 4.5);
    const bg = x.createLinearGradient(0, -4, 0, 5);
    bg.addColorStop(0, '#f0efea'); bg.addColorStop(0.4, '#b9b7b0'); bg.addColorStop(1, '#5b5955');
    x.fillStyle = bg; x.fill();
    return;
  }
  const kw = w || 32, kh = style === 'flat' ? 20 : 23, front = style === 'flat' ? 2.5 : style === 'sculpted' ? 6 : 4.5;
  const r = style === 'flat' ? 3 : 5;
  // Front face.
  roundRect(x, -kw / 2, -kh / 2 + front, kw, kh, r);
  x.fillStyle = shade(cap, -0.32 + dk); x.fill();
  // Top face.
  roundRect(x, -kw / 2 + 0.6, -kh / 2, kw - 1.2, kh - front + 1, r);
  const tg = x.createLinearGradient(0, -kh / 2, 0, kh / 2 - front);
  tg.addColorStop(0, shade(cap, 0.14 + dk)); tg.addColorStop(1, shade(cap, -0.04 + dk));
  x.fillStyle = tg; x.fill();
  if (style === 'sculpted') {
    // Dished top.
    x.beginPath(); x.ellipse(0, -front / 2 - 0.5, kw / 2 - 4, (kh - front) / 2 - 2.5, 0, 0, Math.PI * 2);
    const dg = x.createLinearGradient(0, -kh / 2, 0, kh / 2 - front);
    dg.addColorStop(0, 'rgba(0,0,0,0.22)'); dg.addColorStop(1, 'rgba(255,255,255,0.12)');
    x.fillStyle = dg; x.fill();
  }
  // Edge highlight.
  x.strokeStyle = 'rgba(255,255,255,0.16)'; x.lineWidth = 0.6;
  x.beginPath(); x.moveTo(-kw / 2 + r, -kh / 2 + 0.4); x.lineTo(kw / 2 - r, -kh / 2 + 0.4); x.stroke();
  if (!k.space) legend(x, k, look, 0, -front / 2 - 0.3);
}

function legend(x, k, look, cx, cy) {
  if (!k.label) return;
  const small = k.label.length > 1;
  x.fillStyle = look.legend;
  x.font = `${small ? 600 : 500} ${small ? 5.6 : 9.5}px "IBM Plex Sans", system-ui, sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(k.label, cx, cy + 0.4);
}

function drawKnob(ctx, x, y, w, h, col, L) {
  ctx.save();
  roundRect(ctx, x, y, w, h, 6);
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  const lit = clamp(-L.x, -1, 1);
  g.addColorStop(0, shade(col, 0.1 + 0.1 * lit));
  g.addColorStop(0.3, shade(col, 0.28 + 0.1 * lit));
  g.addColorStop(0.7, col);
  g.addColorStop(1, shade(col, -0.4));
  ctx.fillStyle = g; ctx.fill();
  ctx.clip();
  // Knurling.
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 0.7;
  for (let i = 1; i < 9; i++) { const xx = x + (w * i) / 9; ctx.beginPath(); ctx.moveTo(xx, y + 3); ctx.lineTo(xx, y + h - 3); ctx.stroke(); }
  const vg = ctx.createLinearGradient(0, y, 0, y + h);
  vg.addColorStop(0, 'rgba(255,255,255,0.18)'); vg.addColorStop(0.2, 'rgba(255,255,255,0)'); vg.addColorStop(0.8, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = vg; ctx.fillRect(x, y, w, h);
  ctx.restore();
}

function drawLever(ctx, x, y, pull, L) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.12 * pull);
  ctx.translate(-pull * 10, 0);
  // Shadow.
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineCap = 'round'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(-L.x * 4, -L.y * 4 + 2); ctx.lineTo(-58 - L.x * 4, -30 - L.y * 4 + 2); ctx.stroke();
  const g = ctx.createLinearGradient(0, -34, 0, 4);
  g.addColorStop(0, '#f1f0ec'); g.addColorStop(0.5, '#b4b1aa'); g.addColorStop(1, '#6b6863');
  ctx.strokeStyle = g; ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-30, -6, -58, -30); ctx.stroke();
  // The paddle.
  ctx.translate(-62, -34);
  ctx.rotate(-0.6);
  roundRect(ctx, -12, -4.5, 24, 9, 4.5);
  const pg = ctx.createLinearGradient(0, -4.5, 0, 4.5);
  pg.addColorStop(0, '#f4f3ef'); pg.addColorStop(0.45, '#c3c0b9'); pg.addColorStop(1, '#75726c');
  ctx.fillStyle = pg; ctx.fill();
  ctx.restore();
}

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
