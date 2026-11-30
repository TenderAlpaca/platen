// What happens to the paper itself: folds, crumples, the iron, the punch.
//
// Each is a page-wide mark drawn in order with everything else, so type that was
// there first gets creased over, and type struck afterwards breaks up where it
// crosses a crease (the ink skips the ridge). Ironing flattens what came before
// it, never all the way. Holes are cut out, and stay cut whatever is drawn later.

import { mulberry32, makeCanvas, clamp } from '../util.js';
import { PAPERS } from '../profiles.js';
import { punchHole } from './paper.js';

/** Each pass of the iron keeps this much of a crumple (or fold), down to the floor. */
const IRON = { cm: [0.3, 0.25], cr: [0.5, 0.35] };

/** The paper marks of a page, with the ironing passes, cached until the page changes. */
const NONE = { folds: [], irons: [], punch: -2 };
function paperOf(pg) {
  // Type drawn for show (an envelope's address, the start card) is on a page with no marks.
  if (!pg.marks) return NONE;
  const c = pg._paper;
  const last = pg.marks[pg.marks.length - 1];
  if (c && c.len === pg.marks.length && c.last === last) return c;
  const out = { len: pg.marks.length, last, folds: [], irons: [], punch: -2 };
  for (const m of pg.marks) {
    if (m.k === 'cr' || m.k === 'cm') out.folds.push(m);
    else if (m.k === 'ir') out.irons.push(m.i);
    else if (m.k === 'ph' && out.punch < -1) out.punch = m.i;
  }
  if (PAPERS[pg.paper]?.holes) out.punch = -1;
  Object.defineProperty(pg, '_paper', { value: out, writable: true, configurable: true, enumerable: false });
  return out;
}

/** How much of fold/crumple `mk` is left once the irons between it and mark index `upTo` have been over it. */
export function residue(pg, mk, upTo = Infinity) {
  let n = 0;
  for (const i of paperOf(pg).irons) if (i > mk.i && i < upTo) n++;
  if (!n) return 1;
  const [f, floor] = IRON[mk.k] || IRON.cr;
  return floor + (1 - floor) * f ** n;
}

/** Anything the iron can do something about: a fold or a crumple. */
export function canIron(pg) { return paperOf(pg).folds.length > 0; }
export function isCrumpled(pg) { return paperOf(pg).folds.some((m) => m.k === 'cm'); }
export function hasPaperMarks(pg) { const p = paperOf(pg); return p.folds.length > 0 || p.punch >= 0; }

// ── holes ──────────────────────────────────────────────────────────────

/** Where a two- or three-hole punch goes: 2 on A4 (80 mm apart), 3 on Letter (4¼ in apart). */
export function holeCircles(pg) {
  const ys = pg.w > 600 ? [pg.h / 2 - 306, pg.h / 2, pg.h / 2 + 306] : [pg.h / 2 - 113.4, pg.h / 2 + 113.4];
  return ys.map((y) => ({ x: 34, y, r: 8.5 }));
}

/** Cut the holes out of whatever has been drawn, where `box` reaches them. */
function cutHoles(ctx, pg, box, rim) {
  for (const h of holeCircles(pg)) {
    if (box && (h.x + h.r + 2 < box.x || h.x - h.r - 2 > box.x + box.w || h.y + h.r + 2 < box.y || h.y - h.r - 2 > box.y + box.h)) continue;
    punchHole(ctx, h.x, h.y, h.r);
    if (rim) {
      // The punch presses a faint rim and leaves a slightly ragged edge.
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.strokeStyle = 'rgba(90,80,60,0.2)';
      ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.arc(h.x, h.y, h.r + 0.45, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }
}

/** After any mark is drawn: keep the holes clear if the sheet was punched before it. */
export function keepHolesClear(ctx, pg, mk, box) {
  const p = paperOf(pg);
  if (p.punch < -1 || mk.i <= p.punch || mk.k === 'ph') return;
  cutHoles(ctx, pg, box, false);
}

// ── folds ──────────────────────────────────────────────────────────────

/** The creases of a fold: n panels, folded by hand, so neither straight across nor exactly even. */
function foldLines(mk, pg) {
  const rng = mulberry32(mk.seed);
  const out = [];
  for (let k = 1; k < mk.n; k++) {
    const y = (pg.h * k) / mk.n + (rng() - 0.5) * 7;
    const tilt = (rng() - 0.5) * 4.5;
    out.push({ x0: -2, y0: y - tilt / 2, x1: pg.w + 2, y1: y + tilt / 2, s: 1, valley: k % 2 === 1 });
  }
  return out;
}

function drawFold(ctx, mk, pg, a) {
  const lines = foldLines(mk, pg);
  const band = (y0, y1, stops) => {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    for (const [o, c] of stops) g.addColorStop(o, c);
    ctx.fillStyle = g;
    ctx.fillRect(0, Math.min(y0, y1), 1e4, Math.abs(y1 - y0));
  };
  ctx.save();
  for (const L of lines) {
    ctx.save();
    ctx.translate(L.x0, L.y0);
    ctx.rotate(Math.atan2(L.y1 - L.y0, L.x1 - L.x0));
    const side = L.valley ? 1 : -1;
    const dk = (al) => `rgba(84,72,52,${(al * a).toFixed(3)})`, lt = (al) => `rgba(255,253,246,${(al * a).toFixed(3)})`;
    ctx.globalCompositeOperation = 'multiply';
    // The panel either side doesn't quite lie flat: a soft shadow rolls up to the crease...
    band(0, side * 18, [[0, dk(0.13)], [0.35, dk(0.05)], [1, dk(0)]]);
    // ...and the crease itself is a soft valley, not a line.
    band(-1.6, 1.6, [[0, dk(0)], [0.5, dk(0.2)], [1, dk(0)]]);
    ctx.globalCompositeOperation = 'source-over';
    // Light catching the lip on the other side.
    band(-side * 0.4, -side * 3.2, [[0, lt(0.42)], [1, lt(0)]]);
    ctx.restore();
  }
  ctx.restore();
}

// ── crumples ───────────────────────────────────────────────────────────

/** Bowyer–Watson: triangles over a few hundred points (cached with the mesh, so speed hardly matters). */
function delaunay(px, py) {
  const n = px.length;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, px[i]); y0 = Math.min(y0, py[i]); x1 = Math.max(x1, px[i]); y1 = Math.max(y1, py[i]); }
  const d = Math.max(x1 - x0, y1 - y0) * 20, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const X = [...px, cx - d, cx, cx + d], Y = [...py, cy - d, cy + d, cy - d];
  const circ = (a, b, c) => {
    const ax = X[a], ay = Y[a], bx = X[b], by = Y[b], qx = X[c], qy = Y[c];
    const D = 2 * (ax * (by - qy) + bx * (qy - ay) + qx * (ay - by)) || 1e-9;
    const ux = ((ax * ax + ay * ay) * (by - qy) + (bx * bx + by * by) * (qy - ay) + (qx * qx + qy * qy) * (ay - by)) / D;
    const uy = ((ax * ax + ay * ay) * (qx - bx) + (bx * bx + by * by) * (ax - qx) + (qx * qx + qy * qy) * (bx - ax)) / D;
    return { v: [a, b, c], x: ux, y: uy, r: (ax - ux) ** 2 + (ay - uy) ** 2 };
  };
  let T = [circ(n, n + 1, n + 2)];
  for (let i = 0; i < n; i++) {
    const bad = [], keep = [];
    for (const t of T) ((px[i] - t.x) ** 2 + (py[i] - t.y) ** 2 < t.r ? bad : keep).push(t);
    const count = new Map();
    for (const t of bad) for (let e = 0; e < 3; e++) {
      const a = t.v[e], b = t.v[(e + 1) % 3], k = a < b ? `${a},${b}` : `${b},${a}`;
      const it = count.get(k);
      if (it) it.n++; else count.set(k, { a, b, n: 1 });
    }
    T = keep;
    for (const e of count.values()) if (e.n === 1) T.push(circ(e.a, e.b, i));
  }
  return T.filter((t) => t.v.every((v) => v < n)).map((t) => t.v);
}

const meshCache = new Map();
const LIGHT = (() => { const v = [-0.45, -0.62, 0.65]; const l = Math.hypot(...v); return v.map((c) => c / l); })();

/**
 * A crumpled sheet, flattened again: a jittered triangle mesh whose corners were pushed
 * up and down. Facets catch the light by their slope; where two facets meet at a sharp
 * angle there's a crease.
 */
function crumpleMesh(mk, pg) {
  const key = `${mk.seed}|${pg.w}|${pg.h}`;
  let M = meshCache.get(key);
  if (M) return M;
  const rng = mulberry32(mk.seed);
  const W = pg.w, H = pg.h, cell = 38;
  // A few broad folds run right across the ball; small creases sit on top of them.
  const big = Array.from({ length: 5 }, () => ({ a: rng() * Math.PI, o: (rng() - 0.5) * W, k: (rng() < 0.5 ? -1 : 1) * (6 + rng() * 12) }));
  const vx = [], vy = [];
  // Scattered points (one anywhere in each cell), plus the sheet's edges so the mesh covers it.
  const nx = Math.max(2, Math.round(W / cell)), ny = Math.max(2, Math.round(H / cell));
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { vx.push(((i + 0.1 + rng() * 0.8) * W) / nx); vy.push(((j + 0.1 + rng() * 0.8) * H) / ny); }
  for (let i = 0; i <= nx; i++) { const x = (i * W) / nx; vx.push(x, x); vy.push(0, H); }
  for (let j = 1; j < ny; j++) { const y = (j * H) / ny; vx.push(0, W); vy.push(y, y); }
  const vz = vx.map((x, i) => {
    let z = (rng() - 0.5) * 12;
    for (const b of big) z += b.k * Math.abs(Math.sin(b.a) * (x - W / 2) - Math.cos(b.a) * (vy[i] - H / 2) - b.o) / 140;
    return z;
  });
  const tris = delaunay(vx, vy);
  const normal = ([a, b, c]) => {
    const ux = vx[b] - vx[a], uy = vy[b] - vy[a], uz = vz[b] - vz[a];
    const wx = vx[c] - vx[a], wy = vy[c] - vy[a], wz = vz[c] - vz[a];
    let n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    if (n[2] < 0) n = n.map((v) => -v);
    const l = Math.hypot(...n) || 1;
    return n.map((v) => v / l);
  };
  const ns = tris.map(normal);
  const flat = LIGHT[2];
  const shades = ns.map((n) => n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2] - flat);
  // Corners take the average of the facets around them; each facet blends its own shade with
  // its corners', so the paper rolls smoothly but still steps at a sharp fold.
  const vs = new Float32Array(vx.length), vn = new Uint16Array(vx.length);
  tris.forEach((t, ti) => { for (const v of t) { vs[v] += shades[ti]; vn[v]++; } });
  for (let i = 0; i < vs.length; i++) if (vn[i]) vs[i] /= vn[i];
  const tv = tris.map((t, ti) => t.map((v) => 0.4 * shades[ti] + 0.6 * vs[v]));
  // Creases: shared edges, as sharp as the angle between their two facets.
  const edgeOf = new Map();
  tris.forEach((t, ti) => {
    for (let e = 0; e < 3; e++) {
      const p = t[e], q = t[(e + 1) % 3];
      const k = p < q ? `${p},${q}` : `${q},${p}`;
      const it = edgeOf.get(k);
      if (it) it.t2 = ti; else edgeOf.set(k, { p, q, t1: ti, t2: -1 });
    }
  });
  const edges = [];
  let maxS = 0;
  for (const e of edgeOf.values()) {
    if (e.t2 < 0) continue;
    const n1 = ns[e.t1], n2 = ns[e.t2];
    const s = 1 - (n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]);
    maxS = Math.max(maxS, s);
    edges.push({ x0: vx[e.p], y0: vy[e.p], x1: vx[e.q], y1: vy[e.q], s });
  }
  for (const e of edges) e.s = maxS ? Math.min(1, (e.s / maxS) * 1.6) : 0;
  const strong = edges.filter((e) => e.s > 0.28);
  // Bands of 40 pt for finding the creases near a letter quickly.
  const bands = new Map();
  for (const e of strong) {
    for (let b = Math.floor(Math.min(e.y0, e.y1) / 40); b <= Math.floor(Math.max(e.y0, e.y1) / 40); b++) {
      if (!bands.has(b)) bands.set(b, []);
      bands.get(b).push(e);
    }
  }
  M = { vx, vy, tris, shades, tv, edges, strong, bands };
  meshCache.set(key, M);
  if (meshCache.size > 24) meshCache.delete(meshCache.keys().next().value);
  return M;
}

const texCache = new Map();
const TEX = 1.4; // texture pixels per point: soft enough that creases are shading, not lines
let blurOk = null;

/**
 * A crumple as a lighting texture, drawn once: mid-grey is flat paper, darker is a facet
 * turned from the light, lighter one turned to it, with soft valleys along the sharp creases.
 * Laid over the sheet with hard-light, so it shades paper and type alike.
 */
function crumpleTexture(mk, pg) {
  const key = `${mk.seed}|${pg.w}|${pg.h}`;
  let T = texCache.get(key);
  if (T) return T;
  const M = crumpleMesh(mk, pg);
  const W = Math.ceil(pg.w * TEX), H = Math.ceil(pg.h * TEX);
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, W, H);
  g.scale(TEX, TEX);
  // Shade f (about -0.5..0.5) to grey: hard-light multiplies by 2v below the middle, screens above it.
  const grey = (f) => {
    const v = clamp(128 + f * (f < 0 ? 62 : 44), 60, 200);
    return `rgb(${Math.round(v)},${Math.round(v - (f < 0 ? 2 : 0))},${Math.round(v - (f < 0 ? 6 : 0))})`;
  };
  M.tris.forEach(([p, q, r], ti) => {
    const X = [M.vx[p], M.vx[q], M.vx[r]], Y = [M.vy[p], M.vy[q], M.vy[r]], F = M.tv[ti];
    const lo = Math.min(...F), hi = Math.max(...F);
    const det = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]);
    g.beginPath(); g.moveTo(X[0], Y[0]); g.lineTo(X[1], Y[1]); g.lineTo(X[2], Y[2]); g.closePath();
    if (Math.abs(det) < 1e-6 || hi - lo < 0.004) { g.fillStyle = grey((lo + hi) / 2); g.fill(); return; }
    const A = ((F[1] - F[0]) * (Y[2] - Y[0]) - (F[2] - F[0]) * (Y[1] - Y[0])) / det;
    const B = ((F[2] - F[0]) * (X[1] - X[0]) - (F[1] - F[0]) * (X[2] - X[0])) / det;
    const g2 = A * A + B * B;
    const at = (f) => [X[0] + ((f - F[0]) * A) / g2, Y[0] + ((f - F[0]) * B) / g2];
    const [x0, y0] = at(lo), [x1, y1] = at(hi);
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, grey(lo)); gr.addColorStop(1, grey(hi));
    g.fillStyle = gr;
    g.fill();
    // A hairline of the same fill closes the seams between neighbours.
    g.strokeStyle = gr; g.lineWidth = 0.6; g.stroke();
  });
  // The sharpest creases sink a little: soft and wide, never a drawn line.
  g.lineCap = 'round';
  for (const e of M.edges) {
    if (e.s < 0.3) continue;
    g.strokeStyle = `rgba(70,66,60,${(0.22 * e.s).toFixed(3)})`;
    g.lineWidth = 1.6 + e.s;
    g.beginPath(); g.moveTo(e.x0, e.y0); g.lineTo(e.x1, e.y1); g.stroke();
  }
  // Soften the lot.
  if (blurOk == null) { const t = makeCanvas(1, 1).getContext('2d'); t.filter = 'blur(1px)'; blurOk = t.filter === 'blur(1px)'; }
  if (blurOk) {
    const b = makeCanvas(W, H), bg = b.getContext('2d');
    bg.filter = 'blur(1.1px)';
    bg.drawImage(c, 0, 0);
    T = b;
  } else T = c;
  texCache.set(key, T);
  if (texCache.size > 10) texCache.delete(texCache.keys().next().value);
  return T;
}

function drawCrumple(ctx, mk, pg, a) {
  const T = crumpleTexture(mk, pg);
  ctx.save();
  ctx.globalCompositeOperation = 'hard-light';
  ctx.globalAlpha = Math.min(1, a);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(T, 0, 0, pg.w, pg.h);
  ctx.restore();
}

/** Draw a paper mark (fold, crumple, iron, punch). */
export function drawPaperMark(ctx, mk, pg) {
  // A crease or a crumple shades the paper, not the hole through it: the desk still shows there.
  if (mk.k === 'cr') { drawFold(ctx, mk, pg, residue(pg, mk)); keepHolesClear(ctx, pg, mk, null); }
  else if (mk.k === 'cm') { drawCrumple(ctx, mk, pg, residue(pg, mk)); keepHolesClear(ctx, pg, mk, null); }
  else if (mk.k === 'ph') cutHoles(ctx, pg, null, true);
  // 'ir' leaves nothing of its own: it weakens what came before it.
}

// ── type over creases ──────────────────────────────────────────────────

function segHitsBox(e, b) {
  // Liang–Barsky against the box.
  let t0 = 0, t1 = 1;
  const dx = e.x1 - e.x0, dy = e.y1 - e.y0;
  for (const [p, q] of [[-dx, e.x0 - b.x], [dx, b.x + b.w - e.x0], [-dy, e.y0 - b.y], [dy, b.y + b.h - e.y0]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}

/** Creases a letter was struck across, with how sharp each still was when it was typed. */
export function creasesUnder(pg, mk, box) {
  const p = paperOf(pg);
  if (!p.folds.length) return null;
  const out = [];
  for (const f of p.folds) {
    if (f.i >= mk.i) break;
    const r = residue(pg, f, mk.i);
    if (f.k === 'cr') { for (const L of foldLines(f, pg)) if (segHitsBox(L, box)) out.push({ ...L, s: r }); continue; }
    const M = crumpleMesh(f, pg);
    const seen = new Set();
    for (let b = Math.floor(box.y / 40); b <= Math.floor((box.y + box.h) / 40); b++) {
      for (const e of M.bands.get(b) || []) {
        if (seen.has(e)) continue;
        seen.add(e);
        const k = e.s * r;
        if (k > 0.32 && segHitsBox(e, box)) out.push({ ...e, s: k * 0.8 });
      }
    }
  }
  return out.length ? out : null;
}

/** Bands along creases, as one path: `w` is the half-width at full sharpness. */
export function creaseBands(creases, w, min = 0.1) {
  const path = new Path2D();
  for (const e of creases) {
    const hw = min + w * e.s;
    const dx = e.x1 - e.x0, dy = e.y1 - e.y0, l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * hw, ny = (dx / l) * hw;
    path.moveTo(e.x0 + nx, e.y0 + ny); path.lineTo(e.x1 + nx, e.y1 + ny); path.lineTo(e.x1 - nx, e.y1 - ny); path.lineTo(e.x0 - nx, e.y0 - ny); path.closePath();
  }
  return path;
}

