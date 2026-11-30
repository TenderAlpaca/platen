// Procedural paper textures. Everything is derived from the page seed and drawn
// in page-point space, so tiles line up and a page always renders identically.

import { mulberry32 } from '../util.js';
import { PAPERS } from '../profiles.js';

/**
 * A hole through the paper: cut out, so the desk shows through, with the sheet's own thickness —
 * a sliver of shadow it casts down into the hole on the side away from the light, and the cut
 * edge catching the light on the other.
 */
export function punchHole(ctx, x, y, r) {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
  const sh = new Path2D();
  sh.arc(x, y, r + 0.2, 0, Math.PI * 2);
  sh.arc(x + r * 0.16, y + r * 0.22, r * 0.98, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.fill(sh, 'evenodd');
  ctx.restore();
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 0.45;
  ctx.beginPath(); ctx.arc(x, y, r - 0.15, -0.2, Math.PI * 0.75); ctx.stroke();
  ctx.restore();
}

const GRAIN_PT = 96;     // grain pattern period in points
const MOTTLE_PT = 211;   // a coprime period so repetition isn't visible
const COCKLE_PT = 761;   // the sheet's gentle waviness: long, low swells, another coprime period
const sourceCache = new Map();

/** Which way the light comes from (unit vector, screen axes): set by the lighting. */
let LIGHT = { x: -0.2, y: -0.98 };
export function setPaperLight(L) { LIGHT = { x: L.x, y: L.y }; }

/**
 * Paper is never quite flat: a gentle cockle, lit from the light's side — slopes facing it a touch
 * brighter, slopes turned away a touch darker.
 */
function cockleSource(type, variant) {
  const lx = Math.round(LIGHT.x * 8) / 8, ly = Math.round(LIGHT.y * 8) / 8;
  const key = `c|${type}|${variant}|${lx}|${ly}`;
  let c = sourceCache.get(key);
  if (c) return c;
  const N = 64, G = 3;
  c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(N, N);
  const rng = mulberry32(0x0c0c1e ^ (variant * 7919) ^ type.length * 31);
  const base = new Float32Array(G * G);
  for (let i = 0; i < base.length; i++) base[i] = rng();
  const h = (x, y) => {
    const gx = (x / N) * G, gy = (y / N) * G;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const fx = gx - x0, fy = gy - y0;
    const at = (a, b) => base[(((b % G) + G) % G) * G + (((a % G) + G) % G)];
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
  };
  const stiff = PAPERS[type]?.onion ? 1.5 : 1; // thin paper cockles more
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    // Slope towards the light: positive faces it.
    const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1);
    const v = -(dx * lx + dy * ly) * 5 * stiff;
    const i = (y * N + x) * 4;
    if (v > 0) { img.data[i] = 255; img.data[i + 1] = 252; img.data[i + 2] = 240; }
    else { img.data[i] = 90; img.data[i + 1] = 74; img.data[i + 2] = 52; }
    img.data[i + 3] = Math.round(Math.min(1, Math.abs(v)) * (v > 0 ? 0.022 : 0.018) * 255);
  }
  ctx.putImageData(img, 0, 0);
  sourceCache.set(key, c);
  return c;
}

function grainSource(type, variant, scale) {
  const key = `g|${type}|${variant}|${scale.toFixed(3)}`;
  let c = sourceCache.get(key);
  if (c) return c;
  const paper = PAPERS[type] || PAPERS.bond;
  const N = Math.max(8, Math.round(GRAIN_PT * scale));
  c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(N, N);
  const d = img.data;
  const rng = mulberry32(0x9e3779b1 ^ (variant * 7919) ^ type.length * 131);
  const g = paper.grain;
  const coarse = paper.coarse;
  // Fine grain: per-texel speckle, plus a coarser cell noise for cream/aged.
  const cell = Math.max(1, Math.round(scale * (0.6 + coarse)));
  const cells = Math.ceil(N / cell) + 1;
  const cv = new Float32Array(cells * cells);
  for (let i = 0; i < cv.length; i++) cv[i] = rng();
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      const fine = rng();
      const cc = cv[((y / cell) | 0) % cells * cells + (((x / cell) | 0) % cells)];
      const v = fine * (1 - coarse * 0.5) + cc * coarse * 0.5;
      if (v > 0.5) {
        d[i] = 255; d[i + 1] = 255; d[i + 2] = 250; d[i + 3] = Math.round((v - 0.5) * 2 * g * 0.6 * 255);
      } else {
        d[i] = 92; d[i + 1] = 78; d[i + 2] = 54; d[i + 3] = Math.round((0.5 - v) * 2 * g * 255);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  // Fibres: short curved strokes, wrapped for seamless tiling.
  const fibres = Math.round(70 + coarse * 60);
  ctx.lineCap = 'round';
  for (let f = 0; f < fibres; f++) {
    const x = rng() * N, y = rng() * N;
    const len = (1.5 + rng() * 4.5) * scale;
    const ang = rng() * Math.PI * 2;
    const bend = (rng() - 0.5) * len * 0.8;
    const dark = rng() < 0.55;
    ctx.strokeStyle = dark ? `rgba(105,88,60,${0.05 + rng() * 0.06})` : `rgba(255,255,252,${0.18 + rng() * 0.2})`;
    ctx.lineWidth = Math.max(0.5, (0.12 + rng() * 0.22) * scale);
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      const x0 = x + ox, y0 = y + oy;
      const x1 = x0 + Math.cos(ang) * len, y1 = y0 + Math.sin(ang) * len;
      if (Math.max(x0, x1) < -len || Math.min(x0, x1) > N + len || Math.max(y0, y1) < -len || Math.min(y0, y1) > N + len) continue;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2 - Math.sin(ang) * bend, (y0 + y1) / 2 + Math.cos(ang) * bend, x1, y1);
      ctx.stroke();
    }
  }
  sourceCache.set(key, c);
  trimCache();
  return c;
}

function mottleSource(type, variant) {
  const key = `m|${type}|${variant}`;
  let c = sourceCache.get(key);
  if (c) return c;
  // Low-frequency cloudiness, drawn smoothed and scaled up.
  const N = 48;
  c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(N, N);
  const rng = mulberry32(0x51ed27 ^ (variant * 104729) ^ type.length);
  const base = new Float32Array(16 * 16);
  for (let i = 0; i < base.length; i++) base[i] = rng();
  const sample = (x, y) => {
    const gx = (x / N) * 16, gy = (y / N) * 16;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const fx = gx - x0, fy = gy - y0;
    const at = (a, b) => base[((b + 16) % 16) * 16 + ((a + 16) % 16)];
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = sample(x, y);
    const i = (y * N + x) * 4;
    img.data[i] = 120; img.data[i + 1] = 100; img.data[i + 2] = 70;
    img.data[i + 3] = Math.round(Math.max(0, v - 0.45) * 0.045 * 255);
  }
  ctx.putImageData(img, 0, 0);
  sourceCache.set(key, c);
  return c;
}

function trimCache() {
  if (sourceCache.size <= 40) return;
  for (const k of sourceCache.keys()) {
    if (k.startsWith('g|') || k.startsWith('c|')) { sourceCache.delete(k); if (sourceCache.size <= 32) break; }
  }
}

export function paperBaseCss(type) {
  const p = PAPERS[type] || PAPERS.bond;
  return `rgba(${p.base[0]},${p.base[1]},${p.base[2]},${p.alpha})`;
}

/**
 * Paint paper for a region of a page. `ctx` must already map page points to
 * device pixels (setTransform(scale, 0, 0, scale, ox, oy)).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{paper:string, seed:number, w:number, h:number}} pg
 * @param {{x:number,y:number,w:number,h:number}} r region in points
 * @param {number} scale device px per point
 */
export function paintPaper(ctx, pg, r, scale, type = pg.paper) {
  const paper = PAPERS[type] || PAPERS.bond;
  const rng = mulberry32(pg.seed ^ 0xa5a5a5a5);
  const variant = pg.seed % 3;
  const offX = rng() * GRAIN_PT, offY = rng() * GRAIN_PT;
  const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y);
  const x1 = Math.min(pg.w, r.x + r.w), y1 = Math.min(pg.h, r.y + r.h);
  if (x1 <= x0 || y1 <= y0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.clip();
  ctx.globalCompositeOperation = 'source-over';
  const [br, bg, bb] = paper.base;
  ctx.fillStyle = `rgba(${br},${bg},${bb},${paper.alpha})`;
  ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);

  // Mottling (large scale).
  const ms = mottleSource(type, variant);
  const mp = ctx.createPattern(ms, 'repeat');
  mp.setTransform(new DOMMatrix([MOTTLE_PT / ms.width, 0, 0, MOTTLE_PT / ms.height, -offY, -offX]));
  ctx.fillStyle = mp;
  ctx.imageSmoothingEnabled = true;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);

  // Cockle, lit from the light.
  const cs = cockleSource(type, variant);
  const cp = ctx.createPattern(cs, 'repeat');
  cp.setTransform(new DOMMatrix([COCKLE_PT / cs.width, 0, 0, COCKLE_PT / cs.height, -offX * 2.3, -offY * 1.7]));
  ctx.fillStyle = cp;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);

  // Fine grain and fibres.
  // Baked at most 12 px per point (as fine as it ever was) and stretched when zoomed in further.
  const gs = grainSource(type, variant, Math.min(scale, 12));
  const gp = ctx.createPattern(gs, 'repeat');
  gp.setTransform(new DOMMatrix([GRAIN_PT / gs.width, 0, 0, GRAIN_PT / gs.height, -offX, -offY]));
  ctx.fillStyle = gp;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);

  if (paper.laid) {
    // Laid lines every ~1 mm and chain lines every 25 mm.
    ctx.fillStyle = 'rgba(120,105,80,0.022)';
    const step = 2.83;
    const start = Math.floor(y0 / step) * step;
    for (let y = start; y < y1; y += step) ctx.fillRect(x0, y, x1 - x0, 0.45);
    ctx.fillStyle = 'rgba(120,105,80,0.03)';
    const cstep = 70.87;
    const cs = Math.floor(x0 / cstep) * cstep + (offX % cstep);
    for (let x = cs - cstep; x < x1; x += cstep) ctx.fillRect(x, y0, 0.6, y1 - y0);
  }

  if (paper.rules) {
    // Ruled lines, lined up with the typing grid (first baseline at pg.y0).
    const R = paper.rules;
    const [rr, rg, rb, ra] = R.color;
    ctx.fillStyle = `rgba(${rr},${rg},${rb},${ra})`;
    const top = Math.max(paper.topBand || 0, (pg.y0 ?? 90) - R.spacing * (R.firstAbove || 0));
    const first = (pg.y0 ?? 90) + 1.4 - Math.floor(((pg.y0 ?? 90) + 1.4 - top) / R.spacing) * R.spacing;
    const lw = 0.55;
    for (let y = first + Math.max(0, Math.ceil((y0 - first) / R.spacing)) * R.spacing; y < Math.min(y1, pg.h - 14); y += R.spacing) {
      ctx.fillRect(x0, y, x1 - x0, lw);
    }
    if (paper.topBand) {
      // The pad's heavier header rule.
      ctx.fillStyle = `rgba(${rr},${rg},${rb},${Math.min(1, ra * 1.4)})`;
      if (paper.topBand >= y0 && paper.topBand <= y1) ctx.fillRect(x0, paper.topBand - 0.4, x1 - x0, 1.2);
    }
  }
  if (paper.marginLine) {
    const M = paper.marginLine;
    const [mr, mg, mb, ma] = M.color;
    ctx.fillStyle = `rgba(${mr},${mg},${mb},${ma})`;
    for (const x of M.double ? [M.x - M.double, M.x] : [M.x]) if (x + 1 >= x0 && x <= x1) ctx.fillRect(x, y0, 0.7, y1 - y0);
  }
  if (paper.holes) {
    // Punched holes: 2 on A4 (80 mm apart), 3 on Letter (4¼ in apart). Cut out, so the desk shows through.
    const ys = pg.w > 600 ? [pg.h / 2 - 306, pg.h / 2, pg.h / 2 + 306] : [pg.h / 2 - 113.4, pg.h / 2 + 113.4];
    const hx = 34, hr = 8.5;
    for (const hy of ys) {
      if (hx + hr + 2 < x0 || hx - hr - 2 > x1 || hy + hr + 2 < y0 || hy - hr - 2 > y1) continue;
      punchHole(ctx, hx, hy, hr);
      // A faint pressed rim around each hole.
      ctx.strokeStyle = 'rgba(90,80,60,0.16)';
      ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.arc(hx, hy, hr + 0.5, 0, Math.PI * 2); ctx.stroke();
    }
  }

  if (paper.aged) {
    const W = pg.w, H = pg.h;
    // Yellowed edges.
    const edge = (gx0, gy0, gx1, gy1, a) => {
      const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
      g.addColorStop(0, `rgba(178,128,48,${a})`);
      g.addColorStop(1, 'rgba(178,128,48,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    };
    edge(0, 0, 46, 0, 0.2); edge(W, 0, W - 46, 0, 0.2); edge(0, 0, 0, 52, 0.22); edge(0, H, 0, H - 52, 0.24);
    // Vignette.
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(150,110,50,0)');
    vg.addColorStop(1, 'rgba(150,110,50,0.13)');
    ctx.fillStyle = vg;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    // A slight wave (cockling): broad soft bands of light and shade.
    const wr = mulberry32(pg.seed ^ 0x77);
    for (let i = 0; i < 4; i++) {
      const cy = wr() * H, amp = 0.025 + wr() * 0.03;
      const g = ctx.createLinearGradient(0, cy - 90, 0, cy + 90);
      g.addColorStop(0, 'rgba(90,70,40,0)');
      g.addColorStop(0.45, `rgba(90,70,40,${amp})`);
      g.addColorStop(0.55, `rgba(255,250,235,${amp * 1.6})`);
      g.addColorStop(1, 'rgba(255,250,235,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x0, Math.max(y0, cy - 90), x1 - x0, Math.min(y1, cy + 90) - Math.max(y0, cy - 90));
    }
    // Foxing spots.
    const fr = mulberry32(pg.seed ^ 0xf0f0);
    const n = 14 + Math.floor(fr() * 16);
    for (let i = 0; i < n; i++) {
      const fx = fr() * W, fy = fr() * H, rad = 0.8 + fr() * fr() * 6;
      const a = 0.08 + fr() * 0.16;
      if (fx + rad < x0 || fx - rad > x1 || fy + rad < y0 || fy - rad > y1) { fr(); continue; }
      const g = ctx.createRadialGradient(fx, fy, 0, fx, fy, rad);
      g.addColorStop(0, `rgba(140,88,38,${a})`);
      g.addColorStop(0.6, `rgba(150,96,40,${a * 0.6})`);
      g.addColorStop(1, 'rgba(150,96,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(fx, fy, rad, rad * (0.7 + fr() * 0.5), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
