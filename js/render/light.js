// Scene lighting: a multiply layer over the desk and the paper.
// Modes: a desk lamp (brightness, warmth, side), window daylight with the
// shadow of the frame, a flickering candle, or "follow the clock", which
// picks one of those from your local time of day.

import { clamp } from '../util.js';
import { setPaperLight } from './paper.js';

/** Which way shadows fall (unit vector, screen axes): away from the light. Set by the lighting. */
let SHADOW = { x: 0.45, y: 0.89 };
/** A shadow's offset for something `dist` above the desk (same units back). */
export function shadowOffset(dist) { return { x: SHADOW.x * dist, y: SHADOW.y * dist }; }

export const LIGHT_MODES = [['lamp', 'Desk lamp'], ['window', 'Window'], ['candle', 'Candle'], ['clock', 'Follow the clock']];
export const DEFAULT_LIGHT = { mode: 'lamp', bright: 1, warm: null, side: 'center' };

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** What the clock says the light should be, for an hour 0–24. */
export function clockLight(h) {
  if (h >= 5.5 && h < 9) return { kind: 'window', tint: [255, 226, 196], strength: 0.8, from: 'left', label: 'Morning sun' };
  if (h >= 9 && h < 16) return { kind: 'window', tint: [244, 246, 250], strength: 1, from: 'left', label: 'Daylight' };
  if (h >= 16 && h < 19.5) return { kind: 'window', tint: [255, 214, 168], strength: 0.78, from: 'right', label: 'Late afternoon' };
  if (h >= 19.5 && h < 23.5) return { kind: 'lamp', warm: 0.8, bright: 1, label: 'Evening lamp' };
  return { kind: 'lamp', warm: 0.95, bright: 0.72, label: 'Late night' };
}

export class Lighting {
  constructor(app) {
    this.app = app;
    this.canvas = document.querySelector('#lamp');
    this.ctx = this.canvas.getContext('2d');
    this.settings = { ...DEFAULT_LIGHT };
    this.machineWarm = 0.7;
    this.dark = false;
    this.flick = { on: false, raf: 0, t: 0, a: 1, x: 0, y: 0 };
    this.clockTimer = 0;
    addEventListener('resize', () => this.draw());
  }

  set(settings, machineWarm, dark) {
    this.settings = { ...DEFAULT_LIGHT, ...(settings || {}) };
    if (machineWarm != null) this.machineWarm = machineWarm;
    if (dark != null) this.dark = dark;
    clearInterval(this.clockTimer);
    if (this.settings.mode === 'clock') this.clockTimer = setInterval(() => this.draw(), 5 * 60 * 1000);
    this.setting = true;
    this.draw();
    this.setting = false;
  }

  /** The light actually in use right now. */
  resolve() {
    const s = this.settings;
    const warm = s.warm ?? this.machineWarm;
    if (s.mode === 'window') return { kind: 'window', tint: mix([244, 246, 250], [255, 226, 190], warm * 0.5), strength: s.bright, from: s.side === 'right' ? 'right' : 'left' };
    if (s.mode === 'candle') return { kind: 'candle', warm: 0.6 + warm * 0.4, bright: s.bright };
    if (s.mode === 'clock') {
      const d = new Date();
      const c = clockLight(d.getHours() + d.getMinutes() / 60);
      return c.kind === 'lamp' ? { ...c, bright: c.bright * s.bright, side: s.side } : { ...c, strength: c.strength * s.bright };
    }
    return { kind: 'lamp', warm, bright: s.bright, side: s.side };
  }

  label() {
    const s = this.settings;
    if (s.mode !== 'clock') return LIGHT_MODES.find(([id]) => id === s.mode)?.[1] || 'Desk lamp';
    const d = new Date();
    return `Follows the clock (${clockLight(d.getHours() + d.getMinutes() / 60).label.toLowerCase()} now)`;
  }

  draw() {
    const W = innerWidth, H = innerHeight;
    const k = 0.5; // smooth gradients don't need full resolution
    const cw = Math.max(2, Math.round(W * k)), ch = Math.max(2, Math.round(H * k));
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
    this.canvas.style.width = `${W}px`; this.canvas.style.height = `${H}px`;
    const ctx = this.ctx;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    const L = this.resolve();
    if (L.kind === 'window') this.drawWindow(ctx, W, H, L);
    else this.drawLamp(ctx, W, H, L);
    this.aim(L);
    this.setFlicker(L.kind === 'candle' && !this.app.reducedMotion);
  }

  /**
   * Which way the light comes from, for everything that has relief or casts a shadow: struck letters
   * pressed into the paper, and the sheet's shadow on the desk (always away from the light).
   */
  direction(L = this.resolve()) {
    // z: how high the light stands above the paper (sine of its elevation). Lower lights rake.
    let x, y, relief, z;
    if (L.kind === 'window') { x = L.from === 'right' ? 0.94 : -0.94; y = -0.34; relief = 1.1; z = 0.55; }
    else if (L.kind === 'candle') { x = 0.18; y = 0.98; relief = 1.15; z = 0.42; } // low, from in front
    else { const side = L.side || 'center'; x = side === 'left' ? -0.75 : side === 'right' ? 0.75 : -0.2; y = side === 'center' ? -0.98 : -0.66; relief = 1; z = side === 'center' ? 0.8 : 0.7; }
    const n = Math.hypot(x, y);
    return { x: x / n, y: y / n, relief, z };
  }

  aim(L) {
    const d = this.direction(L);
    const root = document.documentElement.style;
    root.setProperty('--shx', `${(-d.x * 14).toFixed(1)}px`);
    root.setProperty('--shy', `${(-d.y * 14).toFixed(1)}px`);
    const ink = this.app.ink;
    if (!ink) return;
    const changed = !ink.lightDir || Math.abs(ink.lightDir.x - d.x) > 0.01 || Math.abs(ink.lightDir.y - d.y) > 0.01 || ink.relief !== d.relief || ink.lightZ !== d.z;
    ink.lightDir = { x: d.x, y: d.y };
    ink.lightZ = d.z;
    SHADOW = { x: -d.x, y: -d.y };
    // The clock moved the light on its own: the desk's varnish catches it somewhere else now.
    if (changed && !this.setting && !this.app.loading) this.app.paintDeskNow?.();
    if (changed) this.app.props?.draw?.();
    setPaperLight(d);
    ink.relief = d.relief;
    // The letters already on the sheet are lit from the new side: draw it again.
    if (changed && this.app.surface?.pg && !this.app.loading) this.app.surface.refresh();
  }

  /** A pool of lamplight; edges fall into shadow. Multiply colours: white = untouched. */
  drawLamp(ctx, W, H, L) {
    const candle = L.kind === 'candle';
    const sx = W / 2, sy = H * 0.58;
    const side = L.side || 'center';
    const cx = candle ? sx : side === 'left' ? sx - W * 0.22 : side === 'right' ? sx + W * 0.22 : sx;
    const cy = candle ? sy + H * 0.04 : side === 'center' ? sy : sy - H * 0.12;
    const vmax = Math.max(W, H);
    const rx = vmax * (candle ? 0.42 : 0.62), ry = vmax * (candle ? 0.36 : 0.5);
    const b = clamp(L.bright ?? 1, 0.3, 1.5);
    const dk = this.dark ? 1.35 : 1;
    const warmTint = candle ? [255, 196, 128] : [255, 224, 182];
    const tint = mix([255, 252, 246], warmTint, clamp(L.warm ?? 0.7, 0, 1) * (candle ? 1 : 0.55));
    const edge = candle ? [10, 5, 2] : [14, 9, 5];
    const fall = (a) => clamp((a * dk) / b, 0, 0.96);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, rgba(tint, candle ? 0.55 : 0.4));
    g.addColorStop(candle ? 0.12 : 0.18, rgba(tint, candle ? 0.8 : 0.6));
    g.addColorStop(candle ? 0.4 : 0.48, rgba(mix(tint, [70, 48, 28], 0.6), fall(candle ? 0.45 : 0.24)));
    g.addColorStop(1, rgba(edge, fall(candle ? 0.88 : 0.62)));
    ctx.fillStyle = g;
    ctx.fillRect(-rx * 3, -rx * 3, rx * 6, rx * 6);
    ctx.restore();
  }

  /** Daylight from one side, with the soft shadow of the window frame thrown across the desk. */
  drawWindow(ctx, W, H, L) {
    const fromLeft = L.from !== 'right';
    const s = clamp(L.strength ?? 1, 0.3, 1.5);
    const dk = this.dark ? 1.3 : 1;
    // The room: light falls off away from the window.
    const lg = ctx.createLinearGradient(fromLeft ? 0 : W, 0, fromLeft ? W : 0, H * 0.35);
    lg.addColorStop(0, rgba(L.tint, 1));
    lg.addColorStop(0.55, rgba(mix(L.tint, [120, 112, 104], 0.35), 1));
    lg.addColorStop(1, rgba(mix(L.tint, [40, 36, 34], clamp(0.55 * dk / s, 0, 0.9)), 1));
    ctx.fillStyle = lg;
    ctx.fillRect(0, 0, W, H);
    // The window's patch of light, sheared by the angle of the sun, with its frame as soft shadows.
    ctx.save();
    const shear = fromLeft ? 0.42 : -0.42;
    // Placed so the typing line (58 % down, centre) falls inside a pane, clear of the frame's shadows.
    ctx.translate(fromLeft ? -W * 0.1 : W * 1.1, -H * 0.18);
    ctx.transform(1, 0, shear, 1, 0, 0);
    const pw = W * 0.5, ph = H * 0.9;
    const x0 = fromLeft ? 0 : -pw;
    ctx.filter = `blur(${Math.round(Math.min(W, H) * 0.02)}px)`;
    // Shadow everywhere outside the patch...
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = rgba([150, 146, 142], clamp(0.78 * dk / s, 0, 0.92));
    ctx.beginPath();
    ctx.rect(-W * 2, -H * 2, W * 5, H * 5);
    ctx.rect(x0 + pw, 0, -pw, ph); // a hole (counter-clockwise) where the light comes in
    ctx.fill('evenodd');
    // ...and the frame: a cross of bars and the sash, dividing six panes.
    ctx.fillStyle = rgba([112, 106, 100], clamp(0.82 * dk / s, 0, 0.95));
    const bar = Math.max(10, W * 0.016);
    ctx.fillRect(x0 + pw / 2 - bar / 2, 0, bar, ph);
    for (const f of [1 / 3, 2 / 3]) ctx.fillRect(x0, ph * f - bar / 2, pw, bar);
    ctx.restore();
  }

  /** Candle flicker: the light layer breathes and shifts by a few pixels. */
  setFlicker(on) {
    const F = this.flick;
    if (on === F.on) return;
    F.on = on;
    cancelAnimationFrame(F.raf);
    if (!on) { this.canvas.style.opacity = ''; this.canvas.style.transform = ''; return; }
    let last = 0, a = 0, b = 0, c = 0;
    const tick = (t) => {
      if (!F.on) return;
      if (t - last > 45) {
        last = t;
        // Smoothed random walk: mostly steady, with the odd gutter.
        a += (Math.random() - 0.5) * 0.5; a *= 0.86;
        b += (Math.random() - 0.5) * 2.2; b *= 0.9;
        c += (Math.random() - 0.5) * 1.6; c *= 0.9;
        const dip = Math.random() < 0.015 ? 0.12 : 0;
        this.canvas.style.opacity = String(clamp(0.94 + a * 0.08 - dip, 0.78, 1));
        this.canvas.style.transform = `translate(${b.toFixed(1)}px, ${c.toFixed(1)}px) scale(1.01)`;
      }
      F.raf = requestAnimationFrame(tick);
    };
    F.raf = requestAnimationFrame(tick);
  }
}
