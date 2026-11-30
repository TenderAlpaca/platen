// The hammer: the only machine part ever drawn. Typebars rise from a
// semicircular fan below the paper and meet at the type guide; the Selectric
// shows its type ball, the electronics a daisywheel, the Hammond its curved
// type shuttle.

import { clamp, easeOutQuad, makeCanvas } from '../util.js';
import { fanSlot, FAN_SIZE, machineById, fontSizeFor, travels } from '../profiles.js';

const DAISY_N = 48;

const R0 = 0.11; // rest fraction of the projected bar length

export class Hammer {
  constructor(app, canvas) {
    this.app = app;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.bars = [];
    this.jammed = null;
    this.element = { phi: 0, tilt: 0, twist: null, tap: 0, lastDraw: '' };
    this.slugCache = new Map();
    this.flicker = 0;
    this.fades = [];
    this.dirty = true;
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.dpr = dpr;
    this.canvas.width = Math.round(innerWidth * dpr);
    this.canvas.height = Math.round(innerHeight * dpr);
    this.canvas.style.width = innerWidth + 'px';
    this.canvas.style.height = innerHeight + 'px';
    this.dirty = true;
  }

  get kind() { return machineById(this.app.state.m).kind; }
  /** Kinds that are always on screen (drawn whenever the view changes). */
  get persistent() { const k = this.kind; return k === 'element' || k === 'daisy' || k === 'shuttle'; }

  angleFor(ch) {
    const slot = fanSlot(ch);
    return (-65 + (130 * slot) / (FAN_SIZE - 1)) * (Math.PI / 180);
  }

  /** Start a strike animation. Returns a handle (cancel()). */
  strike({ ch, m, cpi, start, rise, ret, f = 0, w = 0 }) {
    const prof = machineById(m);
    if (this.app.reducedMotion || rise <= 0) {
      this.fades.push({ ch, m, cpi, f, w, t0: start + Math.max(0, rise), dur: 120 });
      this.dirty = true;
      return { cancel: () => {} };
    }
    if (prof.kind === 'element' || prof.kind === 'daisy' || prof.kind === 'shuttle') {
      const E = this.element;
      let to = (fanSlot(ch) / FAN_SIZE) * Math.PI * 2;
      if (prof.kind === 'daisy') {
        // Turn the short way round so the petal for `ch` comes to the top.
        to = -Math.PI / 2 - ((fanSlot(ch) % DAISY_N) / DAISY_N) * Math.PI * 2;
        const d = ((to - E.phi) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
        to = E.phi + d;
      }
      E.twist = { t0: start, dur: rise, from: E.phi, to, tilt: prof.kind === 'element' ? ((fanSlot(ch) % 4) - 1.5) * 0.22 : 0, ch };
      this.dirty = true;
      return { cancel: () => { E.twist = null; } };
    }
    const bar = { ch, m, cpi, f, w, angle: this.angleFor(ch), start, rise, ret, impact: start + rise, cancelled: false };
    this.bars.push(bar);
    if (this.bars.length > 24) this.bars.shift();
    this.dirty = true;
    return { cancel: () => { bar.cancelled = true; }, bar };
  }

  /** Lock two bars together at the type guide. */
  jam(barA, ch, m, cpi) {
    const now = performance.now();
    const a = barA ? { ...barA, cancelled: false } : { ch: '?', m, cpi, angle: this.angleFor('?') };
    if (barA) barA.cancelled = true;
    const b = { ch, m, cpi, angle: this.angleFor(ch) };
    if (Math.abs(a.angle - b.angle) < 0.12) b.angle += a.angle > 0 ? -0.25 : 0.25;
    this.jammed = { bars: [a, b], t0: now, freeing: null };
    this.dirty = true;
  }

  unjam() {
    if (!this.jammed) return;
    this.jammed.freeing = performance.now();
    this.dirty = true;
  }

  hitJam(x, y) {
    if (!this.jammed) return false;
    const S = this.app.camera.strikeScreen();
    return Math.hypot(x - S.x, y - (S.y + 60)) < 140;
  }

  slugGlyph(ch, m, cpi, f = 0, w = 0) {
    const key = `${m}|${cpi}|${ch}|${f}|${w}`;
    let c = this.slugCache.get(key);
    if (c) return c;
    const g = this.app.ink.glyph(m, cpi, ch, 3, f, w);
    c = makeCanvas(g.canvas.width, g.canvas.height);
    const x = c.getContext('2d');
    const tint = (color, dx, dy) => {
      const t = makeCanvas(g.canvas.width, g.canvas.height);
      const tc = t.getContext('2d');
      tc.drawImage(g.canvas, 0, 0);
      tc.globalCompositeOperation = 'source-in';
      tc.fillStyle = color;
      tc.fillRect(0, 0, t.width, t.height);
      x.drawImage(t, dx, dy);
    };
    tint('rgba(255,255,255,0.45)', -1, -1);
    tint('rgba(10,12,14,0.85)', 1, 1);
    tint('#6c7278', 0, 0);
    c.g = g;
    this.slugCache.set(key, c);
    if (this.slugCache.size > 200) this.slugCache.delete(this.slugCache.keys().next().value);
    return c;
  }

  get active() {
    return this.dirty || this.bars.length > 0 || !!this.jammed || this.fades.length > 0 || this.flicker > 0 || this.persistent;
  }

  /** How visible the mechanism is at this zoom: fully up to 300 %, gone from 500 %. */
  visibility() { return clamp((5 - this.app.camera.k / 1.5) / 2, 0, 1); }

  /** Zoom changed: update the fade now, even if nothing is moving. */
  zoomed() {
    const show = this.visibility();
    if (show !== this.shown) { this.canvas.style.opacity = String(show); this.shown = show; }
    this.dirty = true;
  }

  frame(now) {
    if (!this.active) return false;
    const ctx = this.ctx;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.persistent && !this.bars.length && !this.jammed && !this.fades.length && !this.flicker) {
      const S = this.app.camera.strikeScreen();
      const sig = `${this.kind}|${S.x.toFixed(1)}|${S.y.toFixed(1)}|${this.app.camera.k.toFixed(3)}|${this.element.twist ? now : ''}|${this.element.tap}|${this.app.state.face}`;
      if (sig === this.element.lastDraw && !this.dirty) return false;
      this.element.lastDraw = sig;
    }
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dirty = false;
    const cam = this.app.camera;
    const S = cam.strikeScreen();
    const z = cam.k / 1.5;
    const vh = innerHeight;
    const Lbase = clamp(vh * 0.62, 300, 760);
    // Zoomed far in, the typebar or type element would cover the screen: it fades out and you watch the ink land.
    const show = this.visibility();
    if (show !== this.shown) { this.canvas.style.opacity = String(show); this.shown = show; }
    if (show === 0) {
      this.bars = this.bars.filter((b) => !b.cancelled && now - b.start < b.rise + b.ret);
      this.fades = this.fades.filter((f) => now - f.t0 < f.dur);
      if (this.jammed?.freeing && now - this.jammed.freeing >= 220) this.jammed = null;
      this.flicker = 0;
      return true;
    }

    if (this.kind === 'element') this.drawElement(ctx, now, S, z);
    else if (this.kind === 'daisy') this.drawDaisy(ctx, now, S, z);
    else if (this.kind === 'shuttle') this.drawShuttle(ctx, now, S, z);

    // With the typewriter drawn, typebars show only in the opening above its cover.
    const clipY = this.app.machineView?.clipY;
    if (clipY != null) { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, innerWidth, clipY); ctx.clip(); }

    // Typebars in flight.
    const live = [];
    for (const b of this.bars) {
      if (b.cancelled) continue;
      const t = now - b.start;
      let a;
      if (t < 0) a = 0;
      else if (t < b.rise) a = Math.pow(t / b.rise, 2);
      else if (t < b.rise + b.ret) a = 1 - easeOutQuad((t - b.rise) / b.ret);
      else continue;
      live.push(b);
      const squash = t >= b.rise && t < b.rise + 17;
      this.drawBar(ctx, S, z, Lbase, b, a, squash);
      if (squash && !b.flexed) { b.flexed = true; this.flicker = now + 18; this.app.onImpactVisual?.(); }
    }
    this.bars = live;

    if (this.jammed) {
      const J = this.jammed;
      let a = 0.955;
      if (J.freeing) {
        const p = (now - J.freeing) / 220;
        if (p >= 1) { this.jammed = null; a = 0; }
        else a = 0.955 * (1 - easeOutQuad(p));
      }
      if (this.jammed) {
        J.bars.forEach((b, i) => {
          const tremble = J.freeing ? 0 : Math.sin(now * 0.11 + i * 1.7) * 0.7;
          this.drawBar(ctx, { x: S.x + tremble * (i ? 1 : -1), y: S.y - 3 * z + Math.cos(now * 0.13 + i) * 0.5 }, z, Lbase, b, a, false);
        });
      }
    }

    if (clipY != null) ctx.restore();

    // Reduced-motion: the slug fades in place.
    const fades = [];
    for (const f of this.fades) {
      const p = (now - f.t0) / f.dur;
      if (p > 1) continue;
      fades.push(f);
      if (p < 0) continue;
      ctx.globalAlpha = 0.9 * (1 - p);
      this.drawSlug(ctx, S.x, S.y, z, 0, f, false);
      ctx.globalAlpha = 1;
    }
    this.fades = fades;

    if (this.flicker > now) {
      const g = ctx.createRadialGradient(S.x, S.y - 4 * z, 0, S.x, S.y - 4 * z, 16 * z);
      g.addColorStop(0, 'rgba(255,248,230,0.16)');
      g.addColorStop(1, 'rgba(255,248,230,0)');
      ctx.fillStyle = g;
      ctx.fillRect(S.x - 20 * z, S.y - 24 * z, 40 * z, 40 * z);
    } else this.flicker = 0;
    return true;
  }

  drawBar(ctx, S, z, Lbase, b, a, squash) {
    const th = b.angle;
    const c = Math.max(Math.cos(th), 0.45);
    const L = Lbase / c;
    const px = S.x + Math.sin(th) * L, py = S.y + Math.cos(th) * L;
    const f = R0 + (1 - R0) * Math.sin((a * Math.PI) / 2);
    const tx = px + (S.x - px) * f, ty = py + (S.y - py) * f;
    const dx = S.x - px, dy = S.y - py;
    const len = Math.hypot(dx, dy);
    const ux = dx / len, uy = dy / len;
    const nx = -uy, ny = ux;
    const persp = 1 + (1 - a) * 0.7;
    const w0 = 4.4 * z * persp, w1 = 3 * z * persp;
    // Shadow cast on the paper.
    ctx.save();
    ctx.globalAlpha = 0.16 * a;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    const so = 5 * z * (1.2 - a * 0.6);
    ctx.moveTo(px + nx * w0 + so, py + ny * w0 + so * 1.4);
    ctx.lineTo(tx + nx * w1 + so, ty + ny * w1 + so * 1.4);
    ctx.lineTo(tx - nx * w1 + so, ty - ny * w1 + so * 1.4);
    ctx.lineTo(px - nx * w0 + so, py - ny * w0 + so * 1.4);
    ctx.fill();
    ctx.restore();
    // The steel arm.
    const g = ctx.createLinearGradient(tx + nx * w1, ty + ny * w1, tx - nx * w1, ty - ny * w1);
    g.addColorStop(0, '#5a5f66');
    g.addColorStop(0.35, '#2b2e33');
    g.addColorStop(1, '#17191c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(px + (nx * w0) / 2, py + (ny * w0) / 2);
    ctx.lineTo(tx + (nx * w1) / 2, ty + (ny * w1) / 2);
    ctx.lineTo(tx - (nx * w1) / 2, ty - (ny * w1) / 2);
    ctx.lineTo(px - (nx * w0) / 2, py - (ny * w0) / 2);
    ctx.closePath();
    ctx.fill();
    // Highlight edge.
    ctx.strokeStyle = 'rgba(222,228,236,0.42)';
    ctx.lineWidth = Math.max(0.6, 0.7 * z);
    ctx.beginPath();
    ctx.moveTo(px + (nx * w0) * 0.38, py + (ny * w0) * 0.38);
    ctx.lineTo(tx + (nx * w1) * 0.38, ty + (ny * w1) * 0.38);
    ctx.stroke();
    this.drawSlug(ctx, tx, ty, z, Math.atan2(uy, ux) + Math.PI / 2, b, squash, persp);
  }

  drawSlug(ctx, x, y, z, rot, b, squash, persp = 1) {
    const prof = machineById(b.m);
    const cpi = b.cpi || prof.pitchCpi;
    const pitch = b.w || 72 / cpi, fs = fontSizeFor(prof, cpi);
    const k = 1.5 * z;
    const w = pitch * k * 1.32 * persp, h = fs * k * 1.42 * persp;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    if (squash) ctx.scale(1.07, 0.86);
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = 5 * z;
    ctx.shadowOffsetX = 2 * z; ctx.shadowOffsetY = 3 * z;
    const g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    g.addColorStop(0, '#9aa0a7');
    g.addColorStop(0.5, '#6b7178');
    g.addColorStop(1, '#3f4348');
    ctx.fillStyle = g;
    const r = 2 * z;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + r, -h / 2);
    ctx.arcTo(w / 2, -h / 2, w / 2, h / 2, r);
    ctx.arcTo(w / 2, h / 2, -w / 2, h / 2, r);
    ctx.arcTo(-w / 2, h / 2, -w / 2, -h / 2, r);
    ctx.arcTo(-w / 2, -h / 2, w / 2, -h / 2, r);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(20,22,25,0.6)';
    ctx.lineWidth = 0.7;
    ctx.stroke();
    // The glyph in relief, mirrored.
    try {
      const sg = this.slugGlyph(b.ch, b.m, cpi, b.f || 0, b.w || 0);
      const gg = sg.g;
      const s = k / gg.R * persp;
      ctx.scale(-1, 1);
      ctx.drawImage(sg, -(gg.ox + (pitch * gg.R) / 2) * s, -(gg.oy - fs * 0.35 * gg.R) * s, sg.width * s, sg.height * s);
    } catch { /* glyph not ready */ }
    ctx.restore();
  }

  drawElement(ctx, now, S, z) {
    const E = this.element;
    const r = 13 * z;
    let lift = 0, scale = 1;
    if (E.twist) {
      const t = now - E.twist.t0;
      const p = clamp(t / E.twist.dur, 0, 1);
      E.phi = E.twist.from + (E.twist.to - E.twist.from) * (1 - Math.pow(1 - p, 3));
      E.tilt = E.twist.tilt * Math.sin(p * Math.PI);
      if (t >= E.twist.dur) {
        const tp = t - E.twist.dur;
        if (tp < 10) { lift = (tp / 10) * 5 * z; scale = 1 + 0.05 * (tp / 10); }
        else if (tp < 60) { lift = (1 - (tp - 10) / 50) * 5 * z; scale = 1 + 0.05 * (1 - (tp - 10) / 50); }
        else { E.twist = null; E.tilt = 0; }
      }
      this.dirty = true;
    }
    const cx = S.x, cy = S.y + r * 1.05 + 5 * z - lift;
    ctx.save();
    // Shadow on the paper.
    const sh = ctx.createRadialGradient(cx + 3 * z, cy + r * 0.9, 0, cx + 3 * z, cy + r * 0.9, r * 1.4);
    sh.addColorStop(0, 'rgba(0,0,0,0.28)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.ellipse(cx + 3 * z, cy + r * 0.9, r * 1.4, r * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
    g.addColorStop(0, '#f2f3f4');
    g.addColorStop(0.45, '#b7bcc1');
    g.addColorStop(1, '#5d6268');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    // Rows of type on the ball surface, rotating with phi and tilt.
    ctx.clip();
    ctx.fillStyle = 'rgba(30,32,36,0.55)';
    const lats = [-0.55, -0.18, 0.18, 0.55];
    for (let li = 0; li < 4; li++) {
      const lat = lats[li] + E.tilt;
      const cl = Math.cos(lat);
      for (let i = 0; i < 22; i++) {
        const ang = (i / 22) * Math.PI * 2 + E.phi;
        const front = Math.cos(ang);
        if (front <= 0.05) continue;
        const x = Math.sin(ang) * r * 0.9 * cl;
        const y = Math.sin(lat) * r * 0.92;
        const sz = 1.6 * z * front * cl;
        ctx.globalAlpha = 0.3 + 0.6 * front;
        ctx.fillRect(x - sz * 0.5, y - sz * 0.7, sz, sz * 1.4);
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // Rim and highlight.
    ctx.save();
    ctx.strokeStyle = 'rgba(30,32,36,0.5)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(cx, cy, r * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.38, cy - r * 0.45, r * 0.22, r * 0.12, -0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Shared twist animation for element-style mechanisms. Returns { lift, tap } (tap 0..1 during the hit). */
  _twist(now, z, liftPx = 5) {
    const E = this.element;
    let lift = 0, tap = 0;
    if (E.twist) {
      const t = now - E.twist.t0;
      const p = clamp(t / E.twist.dur, 0, 1);
      E.phi = E.twist.from + (E.twist.to - E.twist.from) * (1 - Math.pow(1 - p, 3));
      E.tilt = E.twist.tilt * Math.sin(p * Math.PI);
      if (t >= E.twist.dur) {
        const tp = t - E.twist.dur;
        if (tp < 10) tap = tp / 10;
        else if (tp < 60) tap = 1 - (tp - 10) / 50;
        else { E.twist = null; E.tilt = 0; }
        lift = tap * liftPx * z;
      }
      this.dirty = true;
    }
    return { lift, tap };
  }

  /** A daisywheel seen face-on: thin plastic petals, the top one at the print point. */
  drawDaisy(ctx, now, S, z) {
    const E = this.element;
    const { tap } = this._twist(now, z);
    const r = 34 * z, hub = 8.5 * z;
    const cx = S.x, cy = S.y + r + 1.5 * z;
    ctx.save();
    // Soft shadow of the carrier on the paper.
    const sh = ctx.createRadialGradient(cx + 3 * z, cy + 4 * z, 0, cx + 3 * z, cy + 4 * z, r * 1.15);
    sh.addColorStop(0, 'rgba(0,0,0,0.22)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.arc(cx + 3 * z, cy + 4 * z, r * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.translate(cx, cy);
    for (let i = 0; i < DAISY_N; i++) {
      const a = E.phi + (i / DAISY_N) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      // How close this petal is to the print point (straight up).
      const up = Math.max(0, -sa) ** 40;
      const len = r - 2.2 * z + up * tap * 2.4 * z;
      // Smoky translucent plastic: the paper shows through, the petals still read.
      ctx.strokeStyle = `rgba(78,84,92,${0.3 + up * 0.45})`;
      ctx.lineWidth = Math.max(0.6, 1.25 * z);
      ctx.beginPath();
      ctx.moveTo(ca * hub, sa * hub);
      ctx.lineTo(ca * len, sa * len);
      ctx.stroke();
      ctx.save();
      ctx.translate(ca * (len + 1.3 * z), sa * (len + 1.3 * z));
      ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = `rgba(36,40,46,${0.62 + up * 0.35})`;
      ctx.fillRect(-1.3 * z, -1.8 * z, 2.6 * z, 3.6 * z);
      ctx.restore();
    }
    // Hub.
    const g = ctx.createRadialGradient(-hub * 0.3, -hub * 0.35, hub * 0.1, 0, 0, hub);
    g.addColorStop(0, '#f6f7f8');
    g.addColorStop(0.6, '#c9ced3');
    g.addColorStop(1, '#8d9399');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, hub, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,32,36,0.45)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = 'rgba(40,44,50,0.75)';
    ctx.beginPath();
    ctx.arc(0, 0, hub * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // The print hammer's flash at the top petal.
    if (tap > 0) {
      const fg = ctx.createRadialGradient(S.x, S.y - 2 * z, 0, S.x, S.y - 2 * z, 9 * z);
      fg.addColorStop(0, `rgba(255,248,230,${0.18 * tap})`);
      fg.addColorStop(1, 'rgba(255,248,230,0)');
      ctx.fillStyle = fg;
      ctx.fillRect(S.x - 10 * z, S.y - 12 * z, 20 * z, 20 * z);
    }
  }

  /** The Hammond's curved type shuttle: a vulcanite arc that turns the letter into place. */
  drawShuttle(ctx, now, S, z) {
    const E = this.element;
    const { lift, tap } = this._twist(now, z, 2);
    const italic = !!this.app.state.face;
    const R = 42 * z, th = 9 * z, span = 0.8;
    const cx = S.x, cy = S.y + R + 3 * z - lift;
    ctx.save();
    // Shadow.
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = th + 4 * z;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx + 3 * z, cy + 4 * z, R - th / 2, -Math.PI / 2 - span, -Math.PI / 2 + span);
    ctx.stroke();
    // Body.
    const g = ctx.createLinearGradient(cx, cy - R - th, cx, cy - R + th);
    g.addColorStop(0, italic ? '#5a4632' : '#4a4643');
    g.addColorStop(0.35, italic ? '#2e2218' : '#22201e');
    g.addColorStop(1, italic ? '#1b140e' : '#121110');
    ctx.strokeStyle = g;
    ctx.lineWidth = th;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.arc(cx, cy, R - th / 2, -Math.PI / 2 - span, -Math.PI / 2 + span);
    ctx.stroke();
    // Type faces along the outer edge, turning with the shuttle.
    const step = 0.085;
    const off = ((E.phi * 3) % step + step) % step;
    for (let a = -span + off; a <= span; a += step) {
      const ang = -Math.PI / 2 + a;
      const fade = 1 - Math.abs(a) / span;
      ctx.fillStyle = `rgba(214,206,190,${0.18 + 0.5 * fade})`;
      ctx.save();
      ctx.translate(cx + Math.cos(ang) * (R - 1.6 * z), cy + Math.sin(ang) * (R - 1.6 * z));
      ctx.rotate(ang + Math.PI / 2);
      ctx.fillRect(-0.9 * z, -1.1 * z, 1.8 * z, 2.2 * z);
      ctx.restore();
    }
    // The printing position.
    ctx.strokeStyle = 'rgba(232,226,210,0.55)';
    ctx.lineWidth = Math.max(0.7, 0.9 * z);
    ctx.beginPath();
    ctx.moveTo(cx - 2.6 * z, cy - R + 0.4 * z);
    ctx.lineTo(cx + 2.6 * z, cy - R + 0.4 * z);
    ctx.stroke();
    ctx.restore();
    if (tap > 0) {
      // The hammer strikes from behind the paper: a dull flash through the sheet.
      const fg = ctx.createRadialGradient(S.x, S.y - 3 * z, 0, S.x, S.y - 3 * z, 12 * z);
      fg.addColorStop(0, `rgba(255,246,226,${0.2 * tap})`);
      fg.addColorStop(1, 'rgba(255,246,226,0)');
      ctx.fillStyle = fg;
      ctx.fillRect(S.x - 14 * z, S.y - 16 * z, 28 * z, 28 * z);
    }
  }
}
