// The desk: a dark, matte surface drawn procedurally. Wood comes in planks with real grain (growth
// rings arching across flat-sawn boards, pores, seams), the blotter is pebbled leather with stitched
// edges, and varnish catches the light where it falls. Far away (the top of the screen) and right in
// front, the desk is a little out of focus, the way a camera at the typist's eye would see it.

import { mulberry32, makeCanvas, clamp } from '../util.js';
import { DESKS } from '../profiles.js';

const WOODS = {
  walnut: { plank: 270, ring: 9, figure: 0.34, pores: 0.6, sheen: 0.1 },
  oak: { plank: 210, ring: 6.5, figure: 0.3, pores: 1, sheen: 0.07, rays: true },
  birch: { plank: 0, ring: 14, figure: 0.12, pores: 0.15, sheen: 0.06 },
  mahogany: { plank: 330, ring: 11, figure: 0.28, pores: 0.45, sheen: 0.16 },
  blotter: { plank: 270, ring: 9, figure: 0.34, pores: 0.6, sheen: 0.1 },
};
const SHEEN = { linen: 0.03, laminate: 0.07, steel: 0.12, valentine: 0.2, linoleum: 0.08 };

// ── value noise ─────────────────────────────────────────────────────────────────────────────────────
function makeNoise(seed, period = 256) {
  const rng = mulberry32(seed);
  const N = period;
  const g = new Float32Array(N * N);
  for (let i = 0; i < g.length; i++) g[i] = rng();
  return (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const xa = ((x0 % N) + N) % N, ya = ((y0 % N) + N) % N, xb = (xa + 1) % N, yb = (ya + 1) % N;
    const a = g[ya * N + xa], b = g[ya * N + xb], c = g[yb * N + xa], d = g[yb * N + xb];
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
  };
}

/**
 * Paint a desk surface. `size` ({ w, h, scale }) paints a small swatch instead of the whole window.
 * `light` is the direction the light comes from (unit vector, screen axes), for the varnish's sheen.
 */
export function paintDesk(canvas, style, dark, size, light = { x: -0.2, y: -0.98 }) {
  const pr = Math.min(window.devicePixelRatio || 1, size ? 2 : 1.5);
  const cw = size ? size.w : innerWidth, ch = size ? size.h : innerHeight;
  const dpr = pr * (size?.scale ?? 1);
  const W = Math.max(1, Math.round(cw * pr)), H = Math.max(1, Math.round(ch * pr));
  canvas.width = W; canvas.height = H;
  canvas.style.width = cw + 'px';
  canvas.style.height = ch + 'px';
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const d = DESKS[style] || DESKS.walnut;
  const base = dark ? d.dark : d.light;
  const [r, g, b] = base;
  const rng = mulberry32(style.length * 7919 + (dark ? 1 : 0));
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, W, H);

  if (WOODS[style]) paintWood(ctx, W, H, dpr, WOODS[style], base, rng, style.length * 131);
  else if (style === 'steel') {
    // Brushed, painted metal: fine horizontal streaks.
    for (let i = 0; i < H / (1.4 * dpr); i++) {
      const y = rng() * H;
      ctx.fillStyle = rng() < 0.5 ? `rgba(0,0,0,${0.03 + rng() * 0.05})` : `rgba(255,255,255,${0.02 + rng() * 0.035})`;
      ctx.fillRect(rng() * W * 0.3 - W * 0.1, y, W * (0.4 + rng() * 0.9), (0.5 + rng()) * dpr);
    }
  } else if (style === 'valentine') {
    // Glossy red ABS: smooth, with one broad soft reflection.
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.32, `rgba(255,255,255,${dark ? 0.05 : 0.09})`);
    g.addColorStop(0.45, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  } else if (style === 'linen') {
    const step = 2.2 * dpr;
    for (let y = 0; y < H; y += step) {
      ctx.fillStyle = `rgba(${rng() < 0.5 ? '0,0,0' : '255,255,255'},${0.025 + rng() * 0.035})`;
      ctx.fillRect(0, y, W, step * 0.5);
    }
    for (let x = 0; x < W; x += step) {
      ctx.fillStyle = `rgba(${rng() < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + rng() * 0.03})`;
      ctx.fillRect(x, 0, step * 0.5, H);
    }
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.015 + rng() * 0.025})`;
      ctx.fillRect(rng() * W, rng() * H, (3 + rng() * 14) * dpr, 0.7 * dpr);
    }
  } else {
    // Laminate and linoleum: fine speckle.
    const n = Math.round((W * H) / 220);
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = rng() < 0.5 ? `rgba(0,0,0,${0.06 + rng() * 0.08})` : `rgba(255,255,255,${0.025 + rng() * 0.04})`;
      ctx.fillRect(rng() * W, rng() * H, dpr, dpr);
    }
  }
  if (style === 'blotter') paintBlotter(ctx, W, H, dpr, dark, rng, light);
  // Matte micro-noise over everything.
  const img = ctx.getImageData(0, 0, W, H);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const n = (rng() - 0.5) * 10;
    px[i] += n; px[i + 1] += n; px[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
  // Varnish (or paint, or plastic) catches the light where it falls.
  const sheen = (WOODS[style]?.sheen ?? SHEEN[style] ?? 0.05) * (dark ? 0.6 : 1);
  paintSheen(ctx, W, H, light, sheen);
  if (!size) focus(ctx, canvas, W, H);
}

// ── wood ───────────────────────────────────────────────────────────────────────────────────────────
function paintWood(ctx, W, H, dpr, wood, base, rng, seed) {
  // The grain is worked out at half resolution and smoothed up; pores and seams go on at full.
  const S = 2;
  const w = Math.ceil(W / S), h = Math.ceil(H / S);
  const img = ctx.createImageData(w, h);
  const px = img.data;
  const n1 = makeNoise(seed + 1), n2 = makeNoise(seed + 2);
  const PH = wood.plank * dpr, ring = wood.ring * dpr;
  const off = rng() * (PH || 100);
  const planks = new Map();
  const plank = (i) => {
    let p = planks.get(i);
    if (!p) {
      const r = mulberry32(seed * 977 + i * 7919 + 13);
      p = { tone: (r() - 0.5) * 0.14, cx: r() * W, arch: 0.4 + r() * 1.3, warp: 3 + r() * 6, ring: ring * (0.75 + r() * 0.5), ph: r() * 40, n: r() * 100, slope: (r() - 0.5) * 0.02 };
      planks.set(i, p);
    }
    return p;
  };
  for (let j = 0; j < h; j++) {
    const y = j * S;
    const pi = PH ? Math.floor((y + off) / PH) : 0;
    const yy = PH ? y + off - pi * PH : y;
    const p = plank(pi);
    for (let i = 0; i < w; i++) {
      const x = i * S;
      // Flat-sawn: the growth rings arch across the board ("cathedrals"), wobbling as they go.
      const dx = (x - p.cx) / W;
      const warp = (n1(x * 0.004 / dpr + p.n, yy * 0.02 / dpr) - 0.5) * p.warp * ring;
      const phase = (yy + p.arch * dx * dx * (PH || H) * 1.4 + warp + x * p.slope) / p.ring + p.ph;
      const f = phase - Math.floor(phase);
      const late = f * f * f * f * f * f;              // latewood: a dark band at the end of each ring
      const streak = n2(x * 0.0025 / dpr, y * 0.09 / dpr) - 0.5; // fine streaks along the grain
      let c = 1 + p.tone - wood.figure * late + streak * 0.08;
      if (PH) {
        // A seam between boards, with a hair of bevel catching the light.
        const e = Math.min(yy, PH - yy);
        if (e < 1.2 * dpr) c *= 0.45;
        else if (e < 2.6 * dpr && yy < PH / 2) c *= 1.07;
      }
      const k = (j * w + i) * 4;
      px[k] = base[0] * c; px[k + 1] = base[1] * c; px[k + 2] = base[2] * c; px[k + 3] = 255;
    }
  }
  const c = makeCanvas(w, h);
  c.getContext('2d').putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(c, 0, 0, W, H);
  // Pores: short dark flecks along the grain; oak has its medullary rays too.
  const pores = Math.round((W * H) / (900 / wood.pores));
  for (let i = 0; i < pores; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.05 + rng() * 0.09})`;
    ctx.fillRect(rng() * W, rng() * H, (1.5 + rng() * 5) * dpr, 0.7 * dpr);
  }
  if (wood.rays) {
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = `rgba(255,230,200,${0.025 + rng() * 0.035})`;
      ctx.fillRect(rng() * W, rng() * H, (3 + rng() * 14) * dpr, 1.1 * dpr);
    }
  }
}

/** Broad soft highlights where the light falls, and a glint of the light itself. */
function paintSheen(ctx, W, H, L, k) {
  if (k <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  // The pool of reflected light sits towards the light, past the paper.
  const cx = W * (0.5 + L.x * 0.42), cy = H * (0.58 + L.y * 0.5);
  const R = Math.max(W, H) * 0.55;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
  g.addColorStop(0, `rgba(255,236,205,${k})`);
  g.addColorStop(0.35, `rgba(255,236,205,${k * 0.45})`);
  g.addColorStop(1, 'rgba(255,236,205,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // A tighter specular glint on a glossy finish.
  if (k > 0.09) {
    const s = Math.max(W, H) * 0.12;
    const gg = ctx.createRadialGradient(cx, cy, 0, cx, cy, s);
    gg.addColorStop(0, `rgba(255,248,232,${k * 0.9})`);
    gg.addColorStop(1, 'rgba(255,248,232,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(cx - s, cy - s, s * 2, s * 2);
  }
  ctx.restore();
}

/** Depth of field: the far edge of the desk (top) and the near edge (bottom) go soft. */
function focus(ctx, canvas, W, H) {
  const a = makeCanvas(Math.max(1, Math.round(W / 4)), Math.max(1, Math.round(H / 4)));
  const b = makeCanvas(Math.max(1, Math.round(W / 10)), Math.max(1, Math.round(H / 10)));
  const ax = a.getContext('2d'), bx = b.getContext('2d');
  ax.imageSmoothingEnabled = bx.imageSmoothingEnabled = true;
  ax.drawImage(canvas, 0, 0, a.width, a.height);
  bx.drawImage(a, 0, 0, b.width, b.height);
  ax.clearRect(0, 0, a.width, a.height);
  ax.drawImage(b, 0, 0, a.width, a.height);
  // Keep the blur only at the far and near edges.
  ax.globalCompositeOperation = 'destination-in';
  const m = ax.createLinearGradient(0, 0, 0, a.height);
  m.addColorStop(0, 'rgba(0,0,0,0.95)');
  m.addColorStop(0.34, 'rgba(0,0,0,0)');
  m.addColorStop(0.86, 'rgba(0,0,0,0)');
  m.addColorStop(1, 'rgba(0,0,0,0.6)');
  ax.fillStyle = m;
  ax.fillRect(0, 0, a.width, a.height);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(a, 0, 0, W, H);
  ctx.restore();
}

// ── the leather blotter ────────────────────────────────────────────────────────────────────────────
/** A small tile of pebbled leather grain, lit from `L`: light and dark alpha over the base colour. */
function pebble(dpr, L, seed) {
  const T = 128, N = 32; // tile size, and the noise lattice across it (wraps)
  const n = makeNoise(seed, N), m = makeNoise(seed + 9, N / 4);
  const c = makeCanvas(T, T), x = c.getContext('2d');
  const img = x.createImageData(T, T), px = img.data;
  const hgt = (i, j) => {
    const v = n((i / T) * N, (j / T) * N);
    return 1 - Math.abs(v - 0.5) * 2 + (m((i / T) * N / 4, (j / T) * N / 4) - 0.5) * 0.6; // ridged: pebbles between creases
  };
  for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
    const dx = hgt((i + 1) % T, j) - hgt((i + T - 1) % T, j), dy = hgt(i, (j + 1) % T) - hgt(i, (j + T - 1) % T);
    const v = clamp(-(dx * L.x + dy * L.y) * 1.6, -1, 1);
    const k = (j * T + i) * 4;
    if (v > 0) { px[k] = 230; px[k + 1] = 245; px[k + 2] = 230; px[k + 3] = v * 46; }
    else { px[k] = 0; px[k + 1] = 8; px[k + 2] = 4; px[k + 3] = -v * 70; }
  }
  x.putImageData(img, 0, 0);
  return c;
}

/** A green leather desk blotter with leather corners and stitched edges, centred under the typing line. */
function paintBlotter(ctx, W, H, dpr, dark, rng, L) {
  const pw = Math.min(W * 0.86, 1500 * dpr), ph = Math.min(H * 0.78, 1000 * dpr);
  const x = (W - pw) / 2, y = H * 0.58 - ph * 0.5;
  // Shadow, then the pad.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 10 * dpr;
  ctx.shadowOffsetX = -L.x * 5 * dpr; ctx.shadowOffsetY = -L.y * 6 * dpr;
  const baseC = dark ? [20, 44, 32] : [36, 78, 56];
  ctx.fillStyle = `rgb(${baseC[0]},${baseC[1]},${baseC[2]})`;
  ctx.fillRect(x, y, pw, ph);
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, pw, ph); ctx.clip();
  // Leather: soft mottling...
  for (let i = 0; i < 90; i++) {
    const cx = x + rng() * pw, cy = y + rng() * ph, r = (20 + rng() * 90) * dpr;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    const light = rng() < 0.5;
    g.addColorStop(0, light ? `rgba(120,170,130,${0.04 + rng() * 0.05})` : `rgba(0,10,5,${0.05 + rng() * 0.07})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  // ...its pebbled grain, lit from the light...
  const pat = ctx.createPattern(pebble(dpr, L, 4242), 'repeat');
  pat.setTransform(new DOMMatrix([dpr * 0.75, 0, 0, dpr * 0.75, x, y]));
  ctx.fillStyle = pat;
  ctx.fillRect(x, y, pw, ph);
  // ...and a few fine creases.
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 0.7 * dpr;
  for (let i = 0; i < 120; i++) {
    const cx = x + rng() * pw, cy = y + rng() * ph, len = (6 + rng() * 26) * dpr, a = rng() * Math.PI;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); ctx.stroke();
  }
  // Stitching all the way round, just inside the edge.
  const inset = 9 * dpr;
  ctx.setLineDash([5 * dpr, 3.5 * dpr]);
  ctx.lineWidth = 1.1 * dpr;
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.strokeRect(x + inset + 0.8 * dpr, y + inset + 0.8 * dpr, pw - inset * 2, ph - inset * 2);
  ctx.strokeStyle = 'rgba(214,226,200,0.35)';
  ctx.strokeRect(x + inset, y + inset, pw - inset * 2, ph - inset * 2);
  ctx.setLineDash([]);
  ctx.restore();
  // Leather corners: folded over the pad, with a stitched edge and a lit rim.
  const c = Math.min(pw, ph) * 0.16;
  const corner = (ox, oy, sx, sy) => {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 5 * dpr;
    ctx.shadowOffsetX = -L.x * 2.5 * dpr; ctx.shadowOffsetY = -L.y * 3 * dpr;
    ctx.beginPath();
    ctx.moveTo(ox, oy); ctx.lineTo(ox + sx * c, oy); ctx.lineTo(ox, oy + sy * c); ctx.closePath();
    const g = ctx.createLinearGradient(ox, oy, ox + sx * c * 0.5, oy + sy * c * 0.5);
    g.addColorStop(0, dark ? '#24140c' : '#3d2213');
    g.addColorStop(1, dark ? '#3a2214' : '#5a3420');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ox, oy); ctx.lineTo(ox + sx * c, oy); ctx.lineTo(ox, oy + sy * c); ctx.closePath();
    ctx.clip();
    ctx.fillStyle = ctx.createPattern(pebble(dpr, L, 777), 'repeat');
    ctx.globalAlpha = 0.8;
    ctx.fillRect(Math.min(ox, ox + sx * c), Math.min(oy, oy + sy * c), c, c);
    ctx.restore();
    // The folded edge catches the light when it faces it.
    const nx = sx / Math.SQRT2, ny = sy / Math.SQRT2;
    const lit = clamp(-(nx * -L.x + ny * -L.y), 0, 1);
    ctx.strokeStyle = `rgba(255,220,180,${0.12 + 0.3 * lit})`;
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath(); ctx.moveTo(ox + sx * c, oy); ctx.lineTo(ox, oy + sy * c); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,220,180,0.25)';
    ctx.setLineDash([4 * dpr, 4 * dpr]);
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath(); ctx.moveTo(ox + sx * (c - 8 * dpr), oy + sy * 4 * dpr); ctx.lineTo(ox + sx * 4 * dpr, oy + sy * (c - 8 * dpr)); ctx.stroke();
    ctx.setLineDash([]);
  };
  corner(x, y, 1, 1); corner(x + pw, y, -1, 1); corner(x, y + ph, 1, -1); corner(x + pw, y + ph, -1, -1);
  // A thin piped edge.
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 2 * dpr;
  ctx.strokeRect(x + 1 * dpr, y + 1 * dpr, pw - 2 * dpr, ph - 2 * dpr);
}
