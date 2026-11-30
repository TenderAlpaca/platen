// Glyph atlas and the strike-stamping pipeline.
// glyph → placement jitter → density → uneven inking → ribbon texture → defects → bleed → multiply.
// Every random value comes from mulberry32 seeded with the strike's stored seed.

import { mulberry32, clamp, makeCanvas } from '../util.js';
import { MACHINES, machineById, fontSizeFor, isNative, decompose, INK_COLORS, PAPERS, propWidth } from '../profiles.js';
import { paintPaper } from './paper.js';
import { markBBox, PAPER_KINDS } from '../model.js';
import { drawPaperMark, keepHolesClear, creasesUnder, creaseBands } from './fold.js';
import { drawPropMark } from './marks.js';

const PAD_PT = 2.4;
/** How wide the side of a pencil lead shades (points). */
export const SIDE_PT = 7.5;
let grain = null;
/** Speckle of the paper's tooth: where graphite laid flat doesn't reach. */
function graphiteGrain() {
  if (grain) return grain;
  const N = 96;
  grain = makeCanvas(N, N);
  const g = grain.getContext('2d');
  const r = mulberry32(0x9e3779b1);
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = `rgba(0,0,0,${0.15 + r() * 0.55})`;
    g.fillRect(Math.floor(r() * N), Math.floor(r() * N), 1 + (r() < 0.25 ? 1 : 0), 1);
  }
  return grain;
}
const VARIANTS = 6;
const TEX_R = 32; // ribbon weave is baked at most this fine and stretched beyond
const COUNTERS = { e: [0.5, -0.36], o: [0.5, -0.27], a: [0.47, -0.17], g: [0.5, -0.3] };
const GENERIC = 'monospace';
const POWDER = '#f9f7ef';
const clogFields = new WeakMap(); // glyph canvas -> where its counters are
const clogCache = new WeakMap();  // sprite canvas -> Map(level -> filled counters)
const powderCache = new WeakMap(); // sprite canvas -> the same shape in correction powder

/**
 * The closed shapes inside a letter (the eye of the e, the bowl of the o), found by
 * flooding the empty space in from the edges: whatever the flood can't reach is a counter.
 * Each counter pixel gets its distance from the ink, 0 at the edge to 1 in the middle,
 * so gunk can build up from the walls inwards.
 */
function counterField(g) {
  let f = clogFields.get(g.canvas);
  if (f !== undefined) return f;
  const W = g.canvas.width, H = g.canvas.height;
  const a = g.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const open = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) open[i] = a[i * 4 + 3] < 100 ? 1 : 0;
  const seen = new Uint8Array(W * H);
  const q = new Int32Array(W * H);
  let h = 0, t = 0;
  const push = (i) => { if (open[i] && !seen[i]) { seen[i] = 1; q[t++] = i; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (h < t) {
    const i = q[h++], x = i % W;
    if (x > 0) push(i - 1);
    if (x < W - 1) push(i + 1);
    if (i >= W) push(i - W);
    if (i < W * (H - 1)) push(i + W);
  }
  // Counter pixels: open but unreachable. Distance from the ink, breadth first.
  const dist = new Float32Array(W * H).fill(-1);
  h = 0; t = 0;
  let n = 0;
  for (let i = 0; i < W * H; i++) {
    if (!open[i] || seen[i]) continue;
    n++;
    const x = i % W;
    const edge = (x > 0 && !open[i - 1]) || (x < W - 1 && !open[i + 1]) || (i >= W && !open[i - W]) || (i < W * (H - 1) && !open[i + W]);
    if (edge) { dist[i] = 1; q[t++] = i; }
  }
  // Specks too small to matter (a gap in the texture) aren't counters.
  if (n < Math.max(6, (W * H) / 600)) { clogFields.set(g.canvas, null); return null; }
  let dmax = 1;
  while (h < t) {
    const i = q[h++], x = i % W, d = dist[i] + 1;
    const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i < W * (H - 1) ? i + W : -1];
    for (const j of nb) if (j >= 0 && open[j] && !seen[j] && dist[j] < 0) { dist[j] = d; dmax = Math.max(dmax, d); q[t++] = j; }
  }
  const idx = [], dn = [];
  for (let i = 0; i < W * H; i++) if (dist[i] > 0) { idx.push(i); dn.push(dist[i] / dmax); }
  f = { W, H, idx: Int32Array.from(idx), d: Float32Array.from(dn) };
  clogFields.set(g.canvas, f);
  return f;
}

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

let FILTER_OK = null;
function filterSupported() {
  if (FILTER_OK != null) return FILTER_OK;
  try {
    const c = makeCanvas(8, 8).getContext('2d');
    c.filter = 'blur(1px)';
    FILTER_OK = c.filter === 'blur(1px)';
  } catch { FILTER_OK = false; }
  return FILTER_OK;
}

/** Blur `src` onto `dst` (same size), with a multi-tap fallback where ctx.filter is unsupported. */
function blurInto(dstCtx, src, px) {
  if (px <= 0.05) { dstCtx.drawImage(src, 0, 0); return; }
  if (filterSupported()) {
    dstCtx.filter = `blur(${px.toFixed(2)}px)`;
    dstCtx.drawImage(src, 0, 0);
    dstCtx.filter = 'none';
    return;
  }
  const taps = [[0, 0, 0.36], [px, 0, 0.16], [-px, 0, 0.16], [0, px, 0.16], [0, -px, 0.16]];
  const a0 = dstCtx.globalAlpha;
  for (const [dx, dy, w] of taps) { dstCtx.globalAlpha = a0 * w * 1.6; dstCtx.drawImage(src, dx, dy); }
  dstCtx.globalAlpha = a0;
}

export class InkEngine {
  constructor() {
    this.glyphs = new Map();
    this.sprites = new Map();
    this.spritePx = 0;
    this.spriteBudget = 9e6;
    this.coverage = new Map();
    this.textures = new Map();
    // Where the light comes from (unit vector, screen axes) and how strongly it rakes: for the relief of struck letters.
    this.lightDir = { x: -0.45, y: -0.89 };
    this.relief = 1;
    this.fontsLoaded = new Set();
    this.generation = 0;
  }

  families() {
    const s = new Set();
    for (const m of MACHINES) { s.add(m.font.family); m.font.fallbacks.forEach((f) => s.add(f)); }
    return [...s];
  }

  /** Load every typewriter face (with its Latin-extended subset) before rasterizing. */
  async loadFonts(timeoutMs = 6000) {
    if (!document.fonts) return;
    const text = 'AaBbQq0123ÁÉÍÓÖŐÚÜŰáéíóöőúüűàèìòùäçÄÜ´˝¨`^~ˇ˘˚¸';
    const jobs = this.families().map((f) =>
      document.fonts.load(`400 24px "${f}"`, text).then((faces) => { if (faces && faces.length) this.fontsLoaded.add(f); }).catch(() => {}),
    );
    for (const m of MACHINES) if (m.font.italic) jobs.push(document.fonts.load(`italic 400 24px "${m.font.family}"`, text).catch(() => {}));
    await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, timeoutMs))]);
  }

  /** Clear rasterized glyphs (e.g. after a late font load). */
  invalidate() {
    this.glyphs.clear(); this.glyphPx = 0; this.sprites.clear(); this.spritePx = 0; this.coverage.clear(); this.generation++;
  }

  /** True if `family` itself has a glyph for `ch` (compare against two different fallbacks). */
  hasGlyph(family, ch) {
    const key = family + '|' + ch;
    if (this.coverage.has(key)) return this.coverage.get(key);
    let ok = false;
    if (this.fontsLoaded.has(family) || (document.fonts && document.fonts.check(`24px "${family}"`, ch))) {
      if (ch.charCodeAt(0) < 128 && this.fontsLoaded.has(family)) ok = true;
      else {
        const c = makeCanvas(48, 48).getContext('2d', { willReadFrequently: true });
        const probe = (fb) => {
          c.clearRect(0, 0, 48, 48);
          c.font = `32px "${family}", ${fb}`;
          c.fillStyle = '#000';
          c.textBaseline = 'alphabetic';
          c.fillText(ch, 4, 36);
          const d = c.getImageData(0, 0, 48, 48).data;
          let h = 0;
          for (let i = 3; i < d.length; i += 4) h = (h * 31 + d[i]) >>> 0;
          return h + ':' + c.measureText(ch).width.toFixed(2);
        };
        ok = probe('serif') === probe('sans-serif');
      }
    }
    this.coverage.set(key, ok);
    return ok;
  }

  faceFor(prof, ch) {
    if (this.hasGlyph(prof.font.family, ch)) return prof.font.family;
    for (const f of prof.font.fallbacks) if (this.hasGlyph(f, ch)) return f;
    return null;
  }

  /** Coverage report for a machine: characters it needs that no face can draw natively. */
  coverageReport(prof) {
    const needed = [...new Set(['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', prof.charset.native].join(''))];
    const missing = needed.filter((c) => !this.hasGlyph(prof.font.family, c));
    return { machine: prof.id, family: prof.font.family, missing };
  }

  /**
   * Rasterize a glyph (alpha only, black) at `R` px per point.
   * face 1 = the machine's italic shuttle; wPt = proportional advance width.
   */
  glyph(m, cpi, ch, R, faceIdx = 0, wPt = 0) {
    const key = `${m}|${cpi}|${ch}|${R}|${faceIdx}|${wPt}`;
    let g = this.glyphs.get(key);
    if (g) { this.glyphs.delete(key); this.glyphs.set(key, g); return g; }
    const prof = machineById(m);
    const fs = fontSizeFor(prof, cpi);
    const pitch = wPt || 72 / cpi;
    const style = faceIdx && prof.font.italic ? 'italic ' : '';
    const W = Math.ceil((pitch + PAD_PT * 2) * R), H = Math.ceil((fs * 1.75 + PAD_PT * 2) * R);
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    const ox = PAD_PT * R, oy = (PAD_PT + fs * 1.25) * R;
    ctx.fillStyle = '#000';
    ctx.textBaseline = 'alphabetic';
    const xs = prof.font.xScale || 1;
    const ys = prof.font.yScale || 1; // taller or squatter type than the face draws
    const draw = (text, face, dx = 0, dy = 0, sy = 1) => {
      const fam = face ? `"${face}", ` : '';
      ctx.font = `${style}${prof.font.weight} ${fs * R}px ${fam}"Courier Prime", ${GENERIC}`;
      const w = ctx.measureText(text).width * xs;
      ctx.save();
      ctx.translate(ox + (pitch * R - w) / 2 + dx * R, oy + dy * R);
      ctx.scale(xs, sy * ys);
      ctx.fillText(text, 0, 0);
      const spread = prof.font.spreadPt || 0;
      if (spread > 0) {
        // Ink gain: the slug presses ink slightly beyond the drawn outline.
        ctx.strokeStyle = '#000';
        ctx.lineJoin = 'round';
        ctx.lineWidth = spread * 2 * R;
        ctx.strokeText(text, 0, 0);
      }
      ctx.restore();
    };
    const native = isNative(prof, ch);
    const face = this.faceFor(prof, ch);
    const d = decompose(ch);
    if (native && face === prof.font.family) {
      draw(ch, face);
    } else if (d && (!native || face !== prof.font.family)) {
      // Synthesize: base letter plus accent mark(s) as an overstrike.
      draw(d.base, this.faceFor(prof, d.base) || prof.font.family);
      const upper = d.base !== d.base.toLowerCase();
      d.accents.forEach((acc, i) => {
        const af = this.faceFor(prof, acc);
        const below = d.below[i];
        draw(acc, af, 0, below ? 0 : (upper ? -fs * 0.2 : 0), upper && !below ? 0.85 : 1);
      });
    } else {
      draw(ch, face);
    }
    const st = prof.font.stroke;
    if (st) this._impression(c, st, R);
    g = { canvas: c, ox, oy, R, fs, pitch };
    this.glyphs.set(key, g);
    // Least recently used shapes go first once they'd take too much memory (zoomed in, each one is big).
    this.glyphPx = (this.glyphPx || 0) + g.canvas.width * g.canvas.height;
    while (this.glyphPx > 16e6 && this.glyphs.size > 1) {
      const [k0, v0] = this.glyphs.entries().next().value;
      this.glyphs.delete(k0);
      this.glyphPx -= v0.canvas.width * v0.canvas.height + (v0._relief ? v0._relief.width * v0._relief.height : 0);
    }
    return g;
  }

  /**
   * How the slug meets the paper, as stroke shaping (alpha-only glyph canvas):
   * erode sideways to slim the upright strokes, then grow downward (and a
   * little upward) so horizontal strokes print heavy — heaviest at the bottom.
   * st: { thinX, down, up } in points.
   */
  _impression(c, st, R) {
    const W = c.width, H = c.height;
    const ctx = c.getContext('2d');
    const copy = () => { const t = makeCanvas(W, H); t.getContext('2d').drawImage(c, 0, 0); return t; };
    const ex = (st.thinX || 0) * R;
    if (ex > 0.05) {
      const base = copy();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(base, -ex, 0);
      ctx.drawImage(base, ex, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
    const grow = (px, dir) => {
      if (px <= 0.05) return;
      const base = copy();
      const n = Math.max(1, Math.ceil(px));
      for (let k = 1; k <= n; k++) ctx.drawImage(base, 0, dir * (px * k) / n);
    };
    grow((st.down || 0) * R, 1);
    grow((st.up || 0) * R, -1);
  }

  ribbonTexture(variant, strength, R) {
    const key = `${variant}|${strength.toFixed(2)}|${R}`;
    let t = this.textures.get(key);
    if (t) return t;
    const N = Math.round(18 * R);
    t = makeCanvas(N, N);
    const ctx = t.getContext('2d');
    const img = ctx.createImageData(N, N);
    const rng = mulberry32(0xbeef ^ (variant * 2654435761));
    const period = 0.92 * R; // thread spacing
    const phx = rng() * period, phy = rng() * period;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const wx = Math.sin(((x + phx) / period) * Math.PI * 2);
      const wy = Math.sin(((y + phy) / period) * Math.PI * 2);
      const weave = 0.5 + 0.5 * wx * wy; // over/under threads
      const speck = rng();
      let v = 0.85 + 0.12 * (weave - 0.5) * 2 + (speck - 0.5) * 0.38;
      if (speck > 0.985) v -= 0.5; // dry spots
      v = 1 - strength * (1 - clamp(v, 0, 1));
      const i = (y * N + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 0;
      img.data[i + 3] = Math.round(clamp(v, 0, 1) * 255);
    }
    ctx.putImageData(img, 0, 0);
    this.textures.set(key, t);
    return t;
  }

  /** A baked, inked sprite: defects, uneven mask, texture, colour, bleed. */
  sprite(o) {
    const key = `${o.m}|${o.cpi}|${o.ch}|${o.color}|${o.variant}|${o.imp}|${o.bleedMul}|${o.carbon ? 1 : 0}|${o.R}|${o.f || 0}|${o.w || 0}|${o.hs || 0}`;
    let s = this.sprites.get(key);
    if (s) { this.sprites.delete(key); this.sprites.set(key, s); return s; }
    const prof = machineById(o.m);
    const g = this.glyph(o.m, o.cpi, o.ch, o.R, o.f || 0, o.w || 0);
    const { R } = o;
    const W = g.canvas.width, H = g.canvas.height;
    const c1 = makeCanvas(W, H);
    const x1 = c1.getContext('2d');
    x1.drawImage(g.canvas, 0, 0);
    const imp = o.imp;
    const pitchPx = g.pitch * R, fsPx = g.fs * R;
    if (!o.carbon) {
      const def = prof.defects[o.ch];
      if (def && imp > 0) {
        if (def.chips) {
          x1.globalCompositeOperation = 'destination-out';
          const cr = mulberry32(o.ch.charCodeAt(0) * 977);
          for (const ch of def.chips) {
            const cx = g.ox + ch.x * pitchPx, cy = g.oy + ch.y * fsPx;
            const r = ch.r * R * (0.55 + 0.45 * imp);
            x1.beginPath();
            for (let k = 0; k <= 10; k++) {
              const a = (k / 10) * Math.PI * 2;
              const rr = r * (0.75 + cr() * 0.45);
              k ? x1.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr) : x1.moveTo(cx + rr, cy);
            }
            x1.fill();
          }
        }
        if (def.fillCounter && COUNTERS[o.ch]) {
          x1.globalCompositeOperation = 'source-over';
          const [fx, fy] = COUNTERS[o.ch];
          const amt = def.fillCounter * (0.5 + 0.5 * imp);
          const cx = g.ox + fx * pitchPx, cy = g.oy + fy * fsPx;
          const rx = pitchPx * 0.2 * amt + R * 0.2, ry = fsPx * 0.12 * amt + R * 0.2;
          const br = mulberry32(o.ch.charCodeAt(0) * 31);
          x1.fillStyle = 'rgba(0,0,0,0.92)';
          x1.beginPath();
          for (let k = 0; k <= 12; k++) {
            const a = (k / 12) * Math.PI * 2;
            const j = 0.8 + br() * 0.35;
            k ? x1.lineTo(cx + Math.cos(a) * rx * j, cy + Math.sin(a) * ry * j) : x1.moveTo(cx + rx * j, cy);
          }
          x1.fill();
        }
        if (def.faint) this._sideMask(x1, W, H, def.faint, 0.6 * imp);
      }
      // Half-shifted capital: the slug meets the platen high, so its top barely prints.
      if (o.hs) this._sideMask(x1, W, H, 'top', 0.85, g);
      const um = prof.ink.unevenMask;
      if (um !== 'none') this._sideMask(x1, W, H, { top: 'bottom', bottom: 'top', left: 'left', right: 'right' }[um], 0.42 * imp, g);
      if (!prof.ink.film) {
        const tex = this.ribbonTexture(o.variant, 0.55 + 0.45 * imp, Math.min(R, TEX_R));
        x1.globalCompositeOperation = 'destination-in';
        const pat = x1.createPattern(tex, 'repeat');
        if (R > TEX_R) pat.setTransform(new DOMMatrix([R / TEX_R, 0, 0, R / TEX_R, 0, 0]));
        x1.fillStyle = pat;
        x1.fillRect(0, 0, W, H);
      }
    }
    // Colour.
    x1.globalCompositeOperation = 'source-in';
    x1.fillStyle = INK_COLORS[o.color] || INK_COLORS.black;
    x1.fillRect(0, 0, W, H);
    x1.globalCompositeOperation = 'source-over';
    if (!o.carbon && !prof.ink.film && R >= 6) {
      // The type face squeezes ink to its edges: a cloth ribbon prints the rims of a stroke darker
      // than its middle.
      const e = makeCanvas(W, H), xe = e.getContext('2d');
      xe.drawImage(c1, 0, 0);
      xe.globalCompositeOperation = 'destination-out';
      xe.globalAlpha = 0.9;
      blurInto(xe, c1, 0.3 * R);
      x1.globalAlpha = 0.6 * (0.6 + 0.4 * imp);
      x1.drawImage(e, 0, 0);
      x1.globalAlpha = 1;
    }
    // Bleed: a soft halo plus a sharper core.
    const c2 = makeCanvas(W, H);
    const x2 = c2.getContext('2d');
    const bleedPt = o.carbon ? 0.62 : prof.ink.bleedPx * 0.75 * o.bleedMul;
    if (o.carbon) {
      x2.globalAlpha = 0.4;
      x2.drawImage(c1, 0.28 * R, 0.12 * R);
      x2.globalAlpha = 1;
      blurInto(x2, c1, bleedPt * R);
    } else {
      x2.globalAlpha = 0.66;
      blurInto(x2, c1, bleedPt * R);
      x2.globalAlpha = 0.82;
      x2.drawImage(c1, 0, 0);
      x2.globalAlpha = 1;
      // Feathering: nibble the edges with fine noise.
      const feather = this.ribbonTexture((o.variant + 3) % VARIANTS, 0.24 * imp, Math.min(R, TEX_R));
      x2.globalCompositeOperation = 'destination-in';
      const fp = x2.createPattern(feather, 'repeat');
      if (R > TEX_R) fp.setTransform(new DOMMatrix([R / TEX_R, 0, 0, R / TEX_R, 0, 0]));
      x2.fillStyle = fp;
      x2.fillRect(0, 0, W, H);
      x2.globalCompositeOperation = 'source-over';
    }
    s = { canvas: c2, ox: g.ox, oy: g.oy, R };
    this.sprites.set(key, s);
    this.spritePx += W * H;
    // Big sprites (zoomed in) get a bigger budget, so the few letters on screen stay baked.
    const budget = R >= 32 ? Math.max(this.spriteBudget, 20e6) : this.spriteBudget;
    while (this.spritePx > budget && this.sprites.size > 1) {
      const [k0, v0] = this.sprites.entries().next().value;
      this.sprites.delete(k0);
      this.spritePx -= v0.canvas.width * v0.canvas.height;
    }
    return s;
  }

  _sideMask(ctx, W, H, faintSide, k, g) {
    let gr;
    const top = g ? g.oy - g.fs * g.R * 0.75 : 0, bot = g ? g.oy + g.fs * g.R * 0.1 : H;
    if (faintSide === 'top') gr = ctx.createLinearGradient(0, top, 0, bot);
    else if (faintSide === 'bottom') gr = ctx.createLinearGradient(0, bot, 0, top);
    else if (faintSide === 'left') gr = ctx.createLinearGradient(W * 0.2, 0, W * 0.8, 0);
    else gr = ctx.createLinearGradient(W * 0.8, 0, W * 0.2, 0);
    gr.addColorStop(0, `rgba(0,0,0,${1 - k})`);
    gr.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Deterministic per-strike placement and density. */
  strikeParams(mk) {
    const prof = machineById(mk.m);
    const rng = mulberry32(mk.seed);
    const imp = mk.imp ?? 0.8;
    const j = prof.jitter;
    const def = prof.defects[mk.ch] || {};
    const upper = mk.ch !== mk.ch.toLowerCase();
    const dy = (rng() * 2 - 1) * j.baselinePt * imp + (upper ? j.capsBaselineOffsetPt * imp : 0) + (def.baselinePt || 0) * imp
      + (mk.oy || 0) - (mk.hs ? 1.7 : 0);
    const rot = ((rng() * 2 - 1) * j.rotationDeg * imp + (def.rotationDeg || 0) * imp) * Math.PI / 180;
    const dx = (rng() * 2 - 1) * j.xPt * imp + (def.xPt || 0) * imp + (mk.ox || 0);
    const variance = 1 + (rng() * 2 - 1) * prof.ink.variance * imp;
    const pressure = 1 - prof.ink.pressureSensitivity * (1 - (mk.p ?? 1));
    const density = clamp(prof.ink.baseDensity * pressure * (mk.rl ?? 1) * variance, 0.06, 1);
    const variant = Math.floor(rng() * VARIANTS);
    const smearDir = rng() * 2 - 1;
    return { dx, dy, rot, density, variant, smearDir };
  }

  /** Sprite resolution (px per point) for a page scale: steps of two, so zooming in sharpens the letters. */
  atlasRes(scale) {
    if (scale <= 4.5) return 4;
    let R = 8;
    while (R < scale && R < 64) R *= 2;
    return R;
  }

  /** Bake common sprites for a machine in idle time, so first strikes don't hitch. */
  prewarm(m, cpi, imp, paperType, scale) {
    const R = this.atlasRes(scale);
    if (R > 8) return; // zoomed in: only the letters on screen get drawn, on demand
    const paper = PAPERS[paperType] || PAPERS.bond;
    const prof = machineById(m);
    const chars = 'etaoinshrdlucmfwypvbgkjqxzETAOINSHRDLUCMFWYPVBGKJQXZ.,;:\'"-!?()0123456789';
    const jobs = [];
    for (const ch of chars) for (let v = 0; v < VARIANTS; v++) jobs.push([ch, v]);
    const token = (this.prewarmToken = (this.prewarmToken || 0) + 1);
    const step = (deadline) => {
      if (token !== this.prewarmToken) return;
      while (jobs.length && (deadline ? deadline.timeRemaining() > 2 : true)) {
        const [ch, variant] = jobs.shift();
        this.sprite({ m, cpi, ch, color: 'black', variant, imp: Math.round(imp * 10) / 10, bleedMul: paper.bleedMul, carbon: false, R, w: propWidth(prof, ch) || 0 });
        if (!deadline) break;
      }
      if (jobs.length) {
        if (typeof requestIdleCallback === 'function') requestIdleCallback(step, { timeout: 500 });
        else setTimeout(() => step(null), 16);
      }
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(step, { timeout: 500 });
    else setTimeout(() => step(null), 16);
  }

  /** Draw any mark. `ctx` maps page points to device pixels. */
  drawMark(ctx, mk, pg, scale, opts = {}) {
    // Folding, crumpling and punching happen to this sheet, not the carbon copy behind it.
    // A bound book's binding covers the punch holes.
    if (PAPER_KINDS.has(mk.k)) { if (!opts.carbon && !(opts.bound && mk.k === 'ph')) drawPaperMark(ctx, mk, pg); return; }
    // The pencil on its side: shading that leaves the dents white (a rubbing).
    if (mk.k === 'd' && mk.tool === 'side') { if (!opts.carbon) { this.drawSide(ctx, mk, pg, scale); if (!opts.bound) keepHolesClear(ctx, pg, mk, markBBox(mk)); } return; }
    // Coffee and pencil don't go through carbon paper.
    if (mk.k === 'st' || mk.k === 'd' || mk.k === 'sp' || mk.k === 'rd') { if (!opts.carbon) { drawPropMark(ctx, mk, scale); if (!opts.bound) keepHolesClear(ctx, pg, mk, markBBox(mk)); } return; }
    if (mk.k === 's') this.stampStrike(ctx, mk, pg, scale, opts);
    else if (opts.carbon) this.carbonSmudge(ctx, mk);
    else if (mk.k === 'f') this.stampFluid(ctx, mk, scale);
    else if (mk.k === 'l') this.stampLift(ctx, mk, pg, scale, opts);
    else if (mk.k === 'er') this.stampErase(ctx, mk, pg, scale, opts);
    if (!opts.carbon && !opts.bound) keepHolesClear(ctx, pg, mk, markBBox(mk));
  }

  /**
   * Where type was pressed into the paper: each letter's shape at `alpha` (deeper the harder it was
   * struck), in black. Drawn in page points. For rubbings and for the light at the window.
   */
  drawDents(ctx, marks, scale, alpha = 1) {
    const R = this.atlasRes(scale);
    for (const mk of marks) {
      const g = this.glyph(mk.m, mk.cpi, mk.ch, R, mk.f || 0, mk.w || 0);
      const P = this.strikeParams(mk);
      ctx.save();
      ctx.globalAlpha = alpha * (0.5 + 0.5 * clamp(mk.p ?? 1, 0, 1));
      ctx.translate(mk.x + P.dx, mk.y + P.dy);
      if (P.rot) ctx.rotate(P.rot);
      ctx.drawImage(g.canvas, -g.ox / R, -g.oy / R, g.canvas.width / R, g.canvas.height / R);
      ctx.restore();
    }
  }

  /**
   * The pencil held flat: a broad soft band of graphite that only catches the paper's surface, so
   * anything pressed into it stays white — the letters typed here, and on a backing sheet, those
   * typed on every sheet in front of it.
   */
  drawSide(ctx, mk, pg, scale) {
    const p = mk.pts, bb = mk.bb;
    if (!p || p.length < 2 || !bb) return;
    const k = Math.min(scale, 4096 / Math.max(bb.w, bb.h, 1), 6);
    const W = Math.ceil(bb.w * k), H = Math.ceil(bb.h * k);
    const c = makeCanvas(W, H), g = c.getContext('2d');
    g.setTransform(k, 0, 0, k, -bb.x * k, -bb.y * k);
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(58,58,64,0.46)';
    g.lineWidth = SIDE_PT;
    g.beginPath();
    g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    if (p.length === 2) g.lineTo(p[0] + 0.01, p[1]);
    g.stroke();
    // Graphite only takes on the tops of the fibres.
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = g.createPattern(graphiteGrain(), 'repeat');
    g.fillRect(0, 0, W, H);
    // The dents stay clean.
    g.setTransform(k, 0, 0, k, -bb.x * k, -bb.y * k);
    const near = (m) => m.x > bb.x - 14 && m.x < bb.x + bb.w + 4 && m.y > bb.y - 6 && m.y < bb.y + bb.h + 16;
    const own = pg.marks.slice(0, mk.i).filter((m) => m.k === 's' && m.ch && m.ch.trim() && near(m));
    const behind = (pg.impressed || []).filter((m) => m.ch && m.ch.trim() && near(m));
    this.drawDents(g, own, k, 1);
    this.drawDents(g, behind, k, 0.94);
    ctx.drawImage(c, bb.x, bb.y, W / k, H / k);
  }

  /**
   * A struck letter's relief: the type pressed it into the paper, so the rim towards the light is in
   * shade and the far rim catches the light. Drawn under the ink, in the strike's own frame.
   */
  /**
   * A struck letter is a shallow dent in the paper. Its shape, blurred, is the height of the paper
   * there (the type pushes it down, the edges slope); the slope gives each point a surface normal,
   * lit by the light. The wall facing the light darkens, the one turned to it brightens, all in one
   * smooth relief: no offset copies of the letter. (The same as an SVG feDiffuseLighting emboss.)
   * Drawn over the ink, since the light falls on the inked floor of the dent too.
   */
  drawRelief(ctx, mk, R, A) {
    const g = this.glyph(mk.m, mk.cpi, mk.ch, R, mk.f || 0, mk.w || 0);
    const depth = Math.round(0.3 * (0.6 + 0.4 * clamp(mk.p ?? 1, 0, 1)) * this.relief * 20) / 20;
    const c = this.reliefMap(g, depth);
    if (!c) return;
    ctx.globalCompositeOperation = 'source-over';
    // Small on screen, a dent this shallow can't be seen; shading it there only blurs the type.
    ctx.globalAlpha = A * clamp((R - 4) / 6, 0, 1);
    ctx.drawImage(c, -g.ox / R, -g.oy / R, g.canvas.width / R, g.canvas.height / R);
  }

  /** The lighting of one glyph's dent (light and shade as alpha), cached with the glyph. */
  reliefMap(g, depth) {
    const L = this.lightDir || { x: -0.2, y: -0.98 }, z = this.lightZ ?? 0.8;
    const qx = Math.round(L.x * 8) / 8, qy = Math.round(L.y * 8) / 8, qz = Math.round(z * 10) / 10;
    const key = `${qx},${qy},${qz},${depth}`;
    if (g._relief && g._reliefKey === key) return g._relief;
    // Worked out at no more than 10 px a point: the relief is smooth, and drawn scaled up.
    const f = Math.min(1, 10 / g.R), Rw = g.R * f;
    const W = Math.max(2, Math.ceil(g.canvas.width * f)), H = Math.max(2, Math.ceil(g.canvas.height * f));
    const c = makeCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(g.canvas, 0, 0, W, H);
    const src = x.getImageData(0, 0, W, H).data;
    let h = new Float32Array(W * H);
    for (let i = 0; i < h.length; i++) h[i] = src[i * 4 + 3] / 255;
    // Soften the edge into a slope about a third of a point wide (three box passes ≈ a Gaussian).
    const r = Math.max(1, Math.round(0.17 * Rw));
    const tmp = new Float32Array(W * H);
    for (let pass = 0; pass < 3; pass++) {
      for (let j = 0; j < H; j++) {
        let acc = 0; const row = j * W;
        for (let i = -r; i <= r; i++) acc += h[row + clamp(i, 0, W - 1)];
        for (let i = 0; i < W; i++) {
          tmp[row + i] = acc / (2 * r + 1);
          acc += h[row + Math.min(W - 1, i + r + 1)] - h[row + Math.max(0, i - r)];
        }
      }
      for (let i = 0; i < W; i++) {
        let acc = 0;
        for (let j = -r; j <= r; j++) acc += tmp[clamp(j, 0, H - 1) * W + i];
        for (let j = 0; j < H; j++) {
          h[j * W + i] = acc / (2 * r + 1);
          acc += tmp[Math.min(H - 1, j + r + 1) * W + i] - tmp[Math.max(0, j - r) * W + i];
        }
      }
    }
    // Light: across the page from where it is, up from the paper at its height.
    const cz = Math.sqrt(Math.max(0, 1 - z * z));
    const lx = qx * cz, ly = qy * cz, lz = z;
    const out = x.createImageData(W, H), o = out.data;
    const k = depth * Rw / 2; // height (pt) per unit of blurred coverage, per pixel step → slope per pt
    for (let j = 1; j < H - 1; j++) {
      for (let i = 1; i < W - 1; i++) {
        const p = j * W + i;
        // Pushed in: the height is minus the coverage.
        const gx = -(h[p + 1] - h[p - 1]) * k, gy = -(h[p + W] - h[p - W]) * k;
        const nx = -gx, ny = -gy, inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const d = (nx * lx + ny * ly + lz) * inv - lz;
        if (Math.abs(d) < 0.004) continue;
        const q = p * 4;
        if (d > 0) { o[q] = 255; o[q + 1] = 252; o[q + 2] = 242; o[q + 3] = Math.min(120, d * 460); }
        else { o[q] = 40; o[q + 1] = 32; o[q + 2] = 24; o[q + 3] = Math.min(100, -d * 380); }
      }
    }
    x.putImageData(out, 0, 0);
    if (!g._relief) this.glyphPx = (this.glyphPx || 0) + W * H;
    g._relief = c; g._reliefKey = key;
    return c;
  }

  /** The letter's counters filled to `level` (0..1), in the sprite's ink. Cached per sprite and level step. */
  clogSprite(sp, g, level, color) {
    const field = counterField(g);
    if (!field) return null;
    const q = Math.round(level * 10) / 10;
    if (q <= 0) return null;
    let m = clogCache.get(sp.canvas);
    if (!m) { m = new Map(); clogCache.set(sp.canvas, m); }
    let c = m.get(q);
    if (c) return c;
    const { W, H, idx, d } = field;
    const img = new ImageData(W, H);
    const [r, gg, b] = hexRgb(INK_COLORS[color] || INK_COLORS.black);
    const soft = 0.18;
    for (let k = 0; k < idx.length; k++) {
      // Gunk grows in from the walls: a soft front at depth `q`.
      const a = clamp((q * 1.1 - d[k]) / soft + 0.5, 0, 1);
      if (a <= 0) continue;
      const o = idx[k] * 4;
      img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = Math.round(a * 250);
    }
    const raw = makeCanvas(W, H);
    raw.getContext('2d').putImageData(img, 0, 0);
    c = makeCanvas(W, H);
    blurInto(c.getContext('2d'), raw, 0.22 * sp.R);
    m.set(q, c);
    return c;
  }

  /** The letter's shape in white correction powder: the clean slug shape, a touch fatter, chalky. */
  powderSprite(sp, g) {
    let c = powderCache.get(sp.canvas);
    if (c) return c;
    c = makeCanvas(sp.canvas.width, sp.canvas.height);
    const x = c.getContext('2d');
    blurInto(x, g.canvas, 0.2 * sp.R);
    x.drawImage(g.canvas, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = POWDER;
    x.fillRect(0, 0, c.width, c.height);
    // A little grain where the powder didn't take.
    const grain = this.ribbonTexture(2, 0.12, Math.min(sp.R, TEX_R));
    x.globalCompositeOperation = 'destination-in';
    const pat = x.createPattern(grain, 'repeat');
    if (sp.R > TEX_R) pat.setTransform(new DOMMatrix([sp.R / TEX_R, 0, 0, sp.R / TEX_R, 0, 0]));
    x.fillStyle = pat;
    x.fillRect(0, 0, c.width, c.height);
    powderCache.set(sp.canvas, c);
    return c;
  }

  stampStrike(ctx, mk, pg, scale, opts = {}) {
    if (!opts.carbon && opts.gapPass == null) {
      // Struck across a crease: the ink skips the ridge, and prints thin either side of it.
      const box = markBBox(mk);
      const cr = creasesUnder(pg, mk, box);
      if (cr) {
        const soft = creaseBands(cr, 0.75, 0.32), core = creaseBands(cr, 0.32, 0.1);
        ctx.save();
        const p1 = new Path2D(); p1.rect(box.x, box.y, box.w, box.h); p1.addPath(soft);
        ctx.clip(p1, 'evenodd');
        this.stampStrike(ctx, mk, pg, scale, { ...opts, gapPass: 1 });
        ctx.restore();
        ctx.save();
        const p2 = new Path2D(); p2.addPath(soft); p2.addPath(core);
        ctx.clip(p2, 'evenodd');
        this.stampStrike(ctx, mk, pg, scale, { ...opts, gapPass: 0.55 });
        ctx.restore();
        // Right on the ridge the ink only just touches: thin, not gone.
        ctx.save();
        ctx.clip(core);
        this.stampStrike(ctx, mk, pg, scale, { ...opts, gapPass: 0.2 });
        ctx.restore();
        return;
      }
    }
    const A = opts.gapPass ?? 1;
    const R = this.atlasRes(scale);
    const P = this.strikeParams(mk);
    const paper = PAPERS[pg.paper] || PAPERS.bond;
    const imp = Math.round((mk.imp ?? 0.8) * 10) / 10;
    const color = opts.carbon ? (opts.carbonColor || 'carbonBlue') : (INK_COLORS[mk.rb] ? mk.rb : 'black');
    const sp = this.sprite({ m: mk.m, cpi: mk.cpi, ch: mk.ch, color, variant: opts.carbon ? 0 : P.variant, imp, bleedMul: opts.carbon ? 1 : paper.bleedMul, carbon: !!opts.carbon, R, f: mk.f, w: mk.w, hs: opts.carbon ? 0 : mk.hs });
    const w = sp.canvas.width / R, h = sp.canvas.height / R;
    ctx.save();
    ctx.translate(mk.x + P.dx, mk.y + P.dy);
    if (P.rot) ctx.rotate(P.rot);
    if (mk.ct && !opts.carbon) {
      // A correction tab: the letter strikes white powder over what's there, spreading a little.
      // (On the carbon copy behind it, the same letter just prints again.)
      const pw = this.powderSprite(sp, this.glyph(mk.m, mk.cpi, mk.ch, R, mk.f || 0, mk.w || 0));
      const sx = -sp.ox / R, sy = -sp.oy / R, d = 0.18;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = A * (0.5);
      for (const [ox, oy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) ctx.drawImage(pw, sx + ox, sy + oy, w, h);
      ctx.globalAlpha = A * (0.94);
      ctx.drawImage(pw, sx, sy, w, h);
      ctx.restore();
      return;
    }
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = A * (P.density * (opts.carbon ? 0.82 : 1));
    ctx.drawImage(sp.canvas, -sp.ox / R, -sp.oy / R, w, h);
    // The letter is pressed into the paper, lit from wherever the light is.
    if (!opts.carbon && !opts.flat && this.relief > 0 && R > 4) this.drawRelief(ctx, mk, R, A);
    if (mk.cl > 0) {
      // Clogged type: the counters print as ink.
      const g = this.glyph(mk.m, mk.cpi, mk.ch, R, mk.f || 0, mk.w || 0);
      const cs = this.clogSprite(sp, g, mk.cl, color);
      if (cs) { ctx.globalAlpha = A * (Math.min(1, P.density * (opts.carbon ? 0.95 : 1.3))); ctx.drawImage(cs, -sp.ox / R, -sp.oy / R, w, h); }
    }
    if (mk.wet && mk.smear > 0 && !opts.carbon && filterSupported()) {
      // Brushed fluid is thick: a letter typed into it while wet bleeds into a grey cloud.
      ctx.filter = `blur(${(0.55 * mk.smear * scale).toFixed(2)}px)`;
      ctx.globalAlpha = A * (P.density * 0.55 * mk.smear);
      ctx.drawImage(sp.canvas, -sp.ox / R + P.smearDir * 0.5, -sp.oy / R + 0.2, w * 1.04, h);
      ctx.filter = 'none';
    }
    if (mk.smear > 0 && !opts.carbon) {
      // Typing on wet correction fluid drags pigment sideways.
      ctx.globalAlpha = A * (P.density * 0.4 * mk.smear);
      ctx.drawImage(sp.canvas, -sp.ox / R + P.smearDir * 0.9 * mk.smear, -sp.oy / R + 0.25, w * 1.08, h);
      ctx.globalAlpha = A * (0.14 * mk.smear);
      ctx.fillStyle = '#6d6a63';
      ctx.beginPath();
      ctx.ellipse(mk.cpi ? 36 / mk.cpi : 3.6, -4, 4.4, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  stampFluid(ctx, mk, scale) {
    const rng = mulberry32(mk.seed);
    const x0 = mk.x0 - 0.35 - rng() * 0.5, x1 = mk.x1 + 0.35 + rng() * 0.5;
    const top = mk.y - 10.2 - rng() * 0.8, bot = mk.y + 3 + rng() * 0.8;
    const path = new Path2D();
    const w = x1 - x0, h = bot - top;
    const n = Math.max(14, Math.round(w * 1.6 + 10));
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      // Superellipse perimeter around the box, with a wobbly radius.
      const ca = Math.cos(a), sa = Math.sin(a);
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.35), sy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.35);
      const wob = 1 + (rng() - 0.5) * 0.09;
      pts.push([x0 + w / 2 + sx * (w / 2) * wob, top + h / 2 + sy * (h / 2) * (1 + (rng() - 0.5) * 0.12)]);
    }
    for (let i = 0; i <= n; i++) {
      const p = pts[i % n], q = pts[(i + 1) % n];
      const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
      i === 0 ? path.moveTo(mx, my) : path.quadraticCurveTo(p[0], p[1], mx, my);
    }
    path.closePath();
    ctx.save();
    // Soft shadow on the lower right: the patch is slightly raised.
    ctx.globalCompositeOperation = 'multiply';
    ctx.translate(0.3, 0.45);
    if (filterSupported()) ctx.filter = `blur(${(0.5 * scale).toFixed(2)}px)`;
    ctx.fillStyle = 'rgba(96,84,60,0.22)';
    ctx.fill(path);
    ctx.filter = 'none';
    ctx.translate(-0.3, -0.45);
    // Body.
    ctx.globalCompositeOperation = 'source-over';
    const tint = Math.round(rng() * 4);
    ctx.fillStyle = `rgb(${252 - tint},${251 - tint},${245 - tint})`;
    ctx.globalAlpha = 0.97;
    ctx.fill(path);
    ctx.globalAlpha = 1;
    // Brush texture.
    ctx.clip(path);
    ctx.lineCap = 'round';
    const strokes = 5 + Math.round(rng() * 5);
    for (let i = 0; i < strokes; i++) {
      const yy = top + rng() * h;
      ctx.strokeStyle = rng() < 0.5 ? 'rgba(255,255,255,0.55)' : 'rgba(170,160,135,0.12)';
      ctx.lineWidth = 0.15 + rng() * 0.45;
      ctx.beginPath();
      ctx.moveTo(x0 - 1, yy);
      ctx.bezierCurveTo(x0 + w * 0.3, yy + (rng() - 0.5) * 1.5, x0 + w * 0.7, yy + (rng() - 0.5) * 1.5, x1 + 1, yy + (rng() - 0.5));
      ctx.stroke();
    }
    ctx.restore();
    // Raised ridge and a highlight edge.
    ctx.save();
    ctx.strokeStyle = 'rgba(130,118,92,0.24)';
    ctx.lineWidth = 0.22;
    ctx.stroke(path);
    ctx.translate(-0.12, -0.14);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 0.18;
    ctx.stroke(path);
    ctx.restore();
  }

  stampLift(ctx, mk, pg, scale, opts = {}) {
    const rng = mulberry32(mk.seed);
    const tgt = mk.target >= 0 ? pg.marks[mk.target] : null;
    const T = ctx.getTransform();
    if (tgt) {
      const bb = markBBox(tgt);
      const dx0 = Math.floor(T.a * bb.x + T.e), dy0 = Math.floor(T.d * bb.y + T.f);
      const dx1 = Math.ceil(T.a * (bb.x + bb.w) + T.e), dy1 = Math.ceil(T.d * (bb.y + bb.h) + T.f);
      const W = dx1 - dx0, H = dy1 - dy0;
      if (W > 0 && H > 0 && W < 4096 && H < 4096) {
        const tmp = makeCanvas(W, H);
        const tc = tmp.getContext('2d');
        tc.setTransform(T.a, 0, 0, T.d, T.e - dx0, T.f - dy0);
        paintPaper(tc, pg, bb, scale, opts.paperType || pg.paper);
        const mask = makeCanvas(W, H);
        const mc = mask.getContext('2d');
        mc.setTransform(T.a, 0, 0, T.d, T.e - dx0, T.f - dy0);
        const R = this.atlasRes(scale);
        const g = this.glyph(tgt.m, tgt.cpi, tgt.ch, R, tgt.f || 0, tgt.w || 0);
        const P = this.strikeParams(tgt);
        mc.translate(tgt.x + P.dx, tgt.y + P.dy);
        if (P.rot) mc.rotate(P.rot);
        const gw = g.canvas.width / R, gh = g.canvas.height / R;
        if (filterSupported()) mc.filter = `blur(${(0.3 * scale).toFixed(2)}px)`;
        for (let i = 0; i < 3; i++) mc.drawImage(g.canvas, -g.ox / R, -g.oy / R, gw, gh);
        mc.filter = 'none';
        tc.setTransform(1, 0, 0, 1, 0, 0);
        tc.globalCompositeOperation = 'destination-in';
        tc.drawImage(mask, 0, 0);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.85;
        ctx.drawImage(tmp, dx0, dy0);
        ctx.restore();
      }
    }
    // Slightly roughened paper where the tape touched.
    const pitch = 72 / (mk.cpi || 10);
    ctx.save();
    for (let i = 0; i < 26; i++) {
      const px = mk.x + rng() * pitch, py = mk.y - 9 + rng() * 11;
      const light = rng() < 0.6;
      ctx.globalCompositeOperation = light ? 'source-over' : 'multiply';
      ctx.fillStyle = light ? 'rgba(255,255,255,0.22)' : 'rgba(150,140,120,0.08)';
      ctx.fillRect(px, py, 0.25 + rng() * 0.35, 0.2 + rng() * 0.3);
    }
    ctx.restore();
  }

  /**
   * An eraser rubbed through the slot of an erasing shield: the paper shows again with a faint
   * ghost of what was there, the surface roughed up and a little grey from the rubber.
   */
  stampErase(ctx, mk, pg, scale, opts = {}) {
    const rng = mulberry32(mk.seed);
    const x0 = mk.x0 - 0.5, x1 = mk.x1 + 0.5, top = mk.y - 10.6, bot = mk.y + 3.4;
    const T = ctx.getTransform();
    const bb = { x: x0 - 1, y: top - 1, w: x1 - x0 + 2, h: bot - top + 2 };
    const dx0 = Math.floor(T.a * bb.x + T.e), dy0 = Math.floor(T.d * bb.y + T.f);
    const dx1 = Math.ceil(T.a * (bb.x + bb.w) + T.e), dy1 = Math.ceil(T.d * (bb.y + bb.h) + T.f);
    const W = dx1 - dx0, H = dy1 - dy0;
    if (W > 0 && H > 0 && W < 8192 && H < 8192) {
      const tmp = makeCanvas(W, H);
      const tc = tmp.getContext('2d');
      tc.setTransform(T.a, 0, 0, T.d, T.e - dx0, T.f - dy0);
      paintPaper(tc, pg, bb, scale, opts.paperType || pg.paper);
      // The shield's slot gives straight edges, softened where the rubber feathered past them.
      const mask = makeCanvas(W, H);
      const mc = mask.getContext('2d');
      mc.setTransform(T.a, 0, 0, T.d, T.e - dx0, T.f - dy0);
      if (filterSupported()) mc.filter = `blur(${(0.35 * scale).toFixed(2)}px)`;
      mc.fillStyle = '#000';
      mc.beginPath();
      mc.roundRect(x0, top, x1 - x0, bot - top, 1.6);
      mc.fill();
      mc.filter = 'none';
      tc.setTransform(1, 0, 0, 1, 0, 0);
      tc.globalCompositeOperation = 'destination-in';
      tc.drawImage(mask, 0, 0);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.88;
      ctx.drawImage(tmp, dx0, dy0);
      ctx.restore();
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, top, x1 - x0, bot - top);
    ctx.clip();
    // Grey from the rubber, in strokes along the way it was rubbed.
    ctx.globalCompositeOperation = 'multiply';
    ctx.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const yy = top + 1 + rng() * (bot - top - 2);
      ctx.strokeStyle = `rgba(128,118,104,${0.04 + rng() * 0.05})`;
      ctx.lineWidth = 0.8 + rng() * 1.6;
      ctx.beginPath();
      ctx.moveTo(x0 - 1, yy);
      ctx.lineTo(x1 + 1, yy + (rng() - 0.5) * 1.2);
      ctx.stroke();
    }
    // Raised fibres: the surface is roughed up.
    const n = Math.round(18 + (x1 - x0) * 3.2);
    for (let i = 0; i < n; i++) {
      const light = rng() < 0.62;
      ctx.globalCompositeOperation = light ? 'source-over' : 'multiply';
      ctx.fillStyle = light ? `rgba(255,255,255,${0.18 + rng() * 0.2})` : `rgba(140,128,108,${0.08 + rng() * 0.08})`;
      const px = x0 + rng() * (x1 - x0), py = top + rng() * (bot - top);
      ctx.fillRect(px, py, 0.3 + rng() * 0.9, 0.12 + rng() * 0.22);
    }
    ctx.restore();
  }

  /** Carbon copies don't get correction fluid or lift-off; they get finger smudges instead. */
  carbonSmudge(ctx, mk) {
    const rng = mulberry32(mk.seed ^ 0xc0ffee);
    const x = mk.k === 'f' || mk.k === 'er' ? (mk.x0 + mk.x1) / 2 : mk.x + 3;
    const y = mk.y - 4 + (rng() - 0.5) * 8;
    const r = 4 + rng() * 7;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(40,50,100,${0.05 + rng() * 0.05})`);
    g.addColorStop(1, 'rgba(40,50,100,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.4, r, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Random smudges on a carbon page from where the paper was handled. */
  carbonHandling(ctx, pg) {
    const rng = mulberry32(pg.seed ^ 0x5eed);
    const n = 3 + Math.floor(rng() * 4);
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < n; i++) {
      const edge = rng() < 0.7;
      const x = edge ? (rng() < 0.5 ? 10 + rng() * 40 : pg.w - 10 - rng() * 40) : rng() * pg.w;
      const y = rng() * pg.h;
      const r = 6 + rng() * 12;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(40,50,100,${0.03 + rng() * 0.04})`);
      g.addColorStop(1, 'rgba(40,50,100,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.5, r, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
