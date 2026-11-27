// Marks that aren't type: what the things on the desk leave on the paper.
// Coffee rings and drops, a splash, inky thumbprints, fountain-pen blots,
// pencil and pen lines. Drawn in page points with multiply, like the ink;
// every random value comes from the mark's stored seed.

import { mulberry32, clamp, makeCanvas } from '../util.js';
import { INK_COLORS } from '../profiles.js';

const COFFEE = '116,70,30';
const PEN_INK = '22,34,84'; // blue-black
const GRAPHITE = [60, 60, 66];
const TAU = Math.PI * 2;

const hexRgb = (h) => {
  const n = parseInt(h.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
};

/** A radius multiplier that wanders around 1: a few random harmonics. */
function wobble(rng, n, amp) {
  const h = [];
  for (let k = 0; k < n; k++) h.push([2 + k + Math.floor(rng() * (k + 2)), ((rng() * 2 - 1) * amp) / (1 + k * 0.6), rng() * TAU]);
  return (th) => { let v = 1; for (const [f, a, p] of h) v += a * Math.sin(f * th + p); return v; };
}

/** Smooth closed outline around (cx, cy): radius r·f(θ), stretched along `rot`. */
function blobPath(cx, cy, r, f, n = 40, stretch = 1, rot = 0) {
  const pts = [];
  const c = Math.cos(rot), s = Math.sin(rot);
  for (let i = 0; i < n; i++) {
    const th = (i / n) * TAU;
    const rr = r * f(th);
    const lx = Math.cos(th) * rr * stretch, ly = Math.sin(th) * rr;
    pts.push([cx + lx * c - ly * s, cy + lx * s + ly * c]);
  }
  const p = new Path2D();
  for (let i = 0; i <= n; i++) {
    const a = pts[i % n], b = pts[(i + 1) % n];
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    i === 0 ? p.moveTo(mx, my) : p.quadraticCurveTo(a[0], a[1], mx, my);
  }
  p.closePath();
  return p;
}

// ── coffee ──────────────────────────────────────────────────────────────

/** The coffee-ring effect: a faint wash inside, a dark rim, heavier where the mug leaned. */
function ring(ctx, mk) {
  const rng = mulberry32(mk.seed);
  const v = mk.v ?? 1, R = mk.r;
  const f = wobble(rng, 4, 0.016);
  ctx.save();
  ctx.translate(mk.x, mk.y);
  const g = ctx.createRadialGradient(0, 0, R * 0.15, 0, 0, R);
  g.addColorStop(0, `rgba(${COFFEE},${0.008 * v})`);
  g.addColorStop(0.8, `rgba(${COFFEE},${0.02 * v})`);
  g.addColorStop(1, `rgba(${COFFEE},${0.06 * v})`);
  ctx.fillStyle = g;
  ctx.fill(blobPath(0, 0, R * 0.995, f, 72));
  const rim = (rad, alphaMul, gapAt, gap, lean, leanAmt, widthMul) => {
    const N = Math.max(60, Math.round(rad * 2.2));
    ctx.lineCap = 'butt';
    for (let i = 0; i < N; i++) {
      const t0 = (i / N) * TAU, t1 = ((i + 1) / N) * TAU, mid = (t0 + t1) / 2;
      let cover = 1;
      if (gap) {
        const d = Math.abs(((mid - gapAt + Math.PI * 3) % TAU) - Math.PI);
        cover = clamp((d - gap / 2) / 0.6, 0, 1);
        if (cover <= 0) continue;
      }
      const lift = 0.5 + 0.5 * Math.cos(mid - lean);
      const a = (0.14 + 0.36 * (1 - leanAmt + leanAmt * lift)) * v * alphaMul * cover * (0.75 + rng() * 0.5);
      ctx.strokeStyle = `rgba(${COFFEE},${a.toFixed(3)})`;
      ctx.lineWidth = (0.6 + 1.7 * lift * leanAmt + rng() * 0.35) * widthMul;
      ctx.beginPath();
      for (let k = 0; k <= 3; k++) {
        const th = t0 + ((t1 - t0) * k) / 3, rr = rad * f(th);
        k ? ctx.lineTo(Math.cos(th) * rr, Math.sin(th) * rr) : ctx.moveTo(Math.cos(th) * rr, Math.sin(th) * rr);
      }
      ctx.stroke();
    }
  };
  const lean = rng() * TAU, leanAmt = 0.35 + rng() * 0.5;
  const gapAt = rng() * TAU, gap = rng() < 0.5 ? 0.5 + rng() * 1.8 : 0;
  rim(R, 1, gapAt, gap, lean, leanAmt, 1);
  // A second, fainter tide line just inside, where it dried in two goes.
  if (rng() < 0.6) rim(R * (0.9 + rng() * 0.05), 0.28, gapAt + 1, gap * 0.5, lean, leanAmt, 0.7);
  // Set down twice: a partial ghost of the rim, a little off.
  if (rng() < 0.4) {
    const o = 2 + rng() * 5, oa = rng() * TAU;
    ctx.save();
    ctx.translate(Math.cos(oa) * o, Math.sin(oa) * o);
    rim(R * (0.98 + rng() * 0.03), 0.45, oa + Math.PI, 2.5 + rng() * 1.5, lean, leanAmt * 0.6, 0.8);
    ctx.restore();
  }
  // Specks flicked off the rim.
  const specks = Math.floor(rng() * 6);
  for (let i = 0; i < specks; i++) {
    const th = rng() * TAU, d = R * (1.02 + rng() * 0.12);
    drop(ctx, Math.cos(th) * d, Math.sin(th) * d, 0.5 + rng() * 1.4, rng, v * 0.8, COFFEE);
  }
  ctx.restore();
}

/** One drop of coffee: a pale pool that dried with a darker edge. */
function drop(ctx, x, y, r, rng, v, C, stretch = 1, rot = 0) {
  const p = blobPath(x, y, r, wobble(rng, 3, 0.14), 24, stretch, rot);
  ctx.fillStyle = `rgba(${C},${(0.15 * v).toFixed(3)})`;
  ctx.fill(p);
  ctx.strokeStyle = `rgba(${C},${(0.4 * v).toFixed(3)})`;
  ctx.lineWidth = Math.min(0.9, 0.22 + r * 0.1);
  ctx.stroke(p);
}

function drops(ctx, mk) {
  const rng = mulberry32(mk.seed);
  const v = mk.v ?? 1;
  drop(ctx, mk.x, mk.y, mk.r, rng, v, COFFEE, 1 + rng() * 0.25, rng() * TAU);
  const sat = Math.floor(rng() * 4);
  for (let i = 0; i < sat; i++) {
    const th = rng() * TAU, d = mk.r * (1.4 + rng() * 1.6);
    drop(ctx, mk.x + Math.cos(th) * d, mk.y + Math.sin(th) * d, mk.r * (0.15 + rng() * 0.25), rng, v, COFFEE);
  }
}

/** Set down too fast: coffee sloshes out ahead of the mug. */
function splash(ctx, mk) {
  const rng = mulberry32(mk.seed);
  const v = mk.v ?? 1, a = mk.a || 0;
  const reach = 26 + mk.r * 0.5;
  // The wave that went over the rim: a lobe straddling the edge, then a trail of beads.
  const lob = 4 + mk.r * 0.12;
  drop(ctx, mk.x + Math.cos(a) * (mk.r + lob * 0.4), mk.y + Math.sin(a) * (mk.r + lob * 0.4), lob, rng, v * 0.8, COFFEE, 1.5, a + Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const d = mk.r + lob * (1.3 + i * 0.9), th = a + (rng() - 0.5) * 0.25;
    drop(ctx, mk.x + Math.cos(th) * d, mk.y + Math.sin(th) * d, lob * (0.42 - i * 0.07), rng, v, COFFEE);
  }
  const n = 6 + Math.floor(rng() * 8);
  for (let i = 0; i < n; i++) {
    const t = Math.pow(rng(), 0.8);
    const d = mk.r * 0.95 + 4 + t * reach;
    const th = a + (rng() - 0.5) * (0.9 - t * 0.4);
    const r = (1 + mk.r * 0.035) * (1.1 - t * 0.75) * (0.5 + rng());
    drop(ctx, mk.x + Math.cos(th) * d, mk.y + Math.sin(th) * d, r, rng, v, COFFEE, 1 + t * 1.4, th);
  }
}

// ── ink ─────────────────────────────────────────────────────────────────

/** A thumbprint in ribbon ink: broken ridges around a whorl, heaviest where it pressed. */
function thumb(ctx, mk) {
  const rng = mulberry32(mk.seed);
  const v = mk.v ?? 1;
  const col = hexRgb(INK_COLORS[mk.rb] || INK_COLORS.black);
  const ry = mk.r, rx = mk.r * 0.76;
  ctx.save();
  ctx.translate(mk.x, mk.y);
  ctx.rotate(mk.a || 0);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx * 1.03, ry * 1.03, 0, 0, TAU);
  ctx.clip();
  const cx = (rng() - 0.5) * rx * 0.3, cy = -ry * 0.12 + (rng() - 0.5) * ry * 0.15;
  const press = { x: (rng() - 0.5) * rx * 0.6, y: (rng() - 0.35) * ry * 0.5 };
  const spacing = 1.45 + rng() * 0.2;
  const wf = wobble(rng, 4, 0.045);
  const maxR = Math.hypot(rx + Math.abs(cx), ry + Math.abs(cy)) * 1.05;
  // Overall smudge where the ink sat between the ridges.
  const sg = ctx.createRadialGradient(press.x, press.y, 0, press.x, press.y, ry);
  sg.addColorStop(0, `rgba(${col},${(0.09 * v).toFixed(3)})`);
  sg.addColorStop(1, `rgba(${col},0)`);
  ctx.fillStyle = sg;
  ctx.fillRect(-rx * 1.1, -ry * 1.1, rx * 2.2, ry * 2.2);
  ctx.lineWidth = spacing * 0.5;
  ctx.lineCap = 'butt';
  for (let rr = spacing * 0.7; rr < maxR; rr += spacing) {
    const ex = rr * 0.84, ey = rr * 1.04;
    let th = rng() * TAU;
    const end = th + TAU;
    while (th < end) {
      const dth = Math.min(end - th, (3 + rng() * 11) / rr);
      const tm = th + dth / 2;
      const mxp = cx + Math.cos(tm) * ex * wf(tm), myp = cy + Math.sin(tm) * ey * wf(tm);
      const d = Math.hypot(mxp / rx, myp / ry);
      if (d < 1.03) {
        const edge = clamp((1.02 - d) / 0.28, 0, 1);
        const pr = Math.exp(-(((mxp - press.x) ** 2) / (rx * rx * 0.8) + ((myp - press.y) ** 2) / (ry * ry * 0.8)));
        const a = v * edge * (0.1 + 0.55 * pr) * (0.55 + rng() * 0.7);
        if (a > 0.02) {
          ctx.strokeStyle = `rgba(${col},${a.toFixed(3)})`;
          ctx.beginPath();
          const steps = Math.max(2, Math.ceil((dth * rr) / 1.5));
          for (let k = 0; k <= steps; k++) {
            const t = th + (dth * k) / steps;
            const x = cx + Math.cos(t) * ex * wf(t), y = cy + Math.sin(t) * ey * wf(t);
            k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.stroke();
        }
      }
      th += dth + (rng() < 0.3 ? (0.8 + rng() * 2) / rr : 0.35 / rr);
    }
  }
  ctx.restore();
}

/** The nib rested on the paper: a pool of ink, darker at its edge, a few flecks around it. */
function blot(ctx, mk) {
  const rng = mulberry32(mk.seed);
  const v = mk.v ?? 1, r = mk.r;
  ctx.save();
  ctx.fillStyle = `rgba(${PEN_INK},${(0.1 * v).toFixed(3)})`;
  ctx.fill(blobPath(mk.x, mk.y, r * 1.22, wobble(rng, 5, 0.2), 40));
  const p = blobPath(mk.x, mk.y, r, wobble(rng, 5, 0.15), 40);
  ctx.fillStyle = `rgba(${PEN_INK},${(0.7 * v).toFixed(3)})`;
  ctx.fill(p);
  ctx.strokeStyle = `rgba(${PEN_INK},${(0.8 * v).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.35, r * 0.09);
  ctx.stroke(p);
  const n = 1 + Math.floor(rng() * 5);
  for (let i = 0; i < n; i++) {
    const th = rng() * TAU, d = r * (1.35 + rng() * 1.3), s = r * (0.07 + rng() * 0.16);
    ctx.fillStyle = `rgba(${PEN_INK},${(0.7 * v).toFixed(3)})`;
    ctx.fill(blobPath(mk.x + Math.cos(th) * d, mk.y + Math.sin(th) * d, s, wobble(rng, 2, 0.2), 14));
  }
  ctx.restore();
}

// ── pencil and pen lines ───────────────────────────────────────────────

/** Strokes are drawn once, opaque, into their own canvas, then laid on with multiply — so joins never double up. */
const strokeCache = new WeakMap();

function strokeCanvas(mk, scale) {
  const hit = strokeCache.get(mk);
  if (hit && hit.scale === scale) return hit.canvas;
  const bb = mk.bb;
  const cv = makeCanvas(bb.w * scale + 2, bb.h * scale + 2);
  const g = cv.getContext('2d');
  g.setTransform(scale, 0, 0, scale, -bb.x * scale, -bb.y * scale);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const p = mk.pts, n = p.length / 2;
  const rng = mulberry32(mk.seed);
  if (mk.tool === 'pencil') {
    // Graphite: a soft core and two broken grain lines beside it.
    const path = (ox, oy) => {
      g.beginPath();
      g.moveTo(p[0] + ox, p[1] + oy);
      if (n === 1) g.lineTo(p[0] + ox + 0.01, p[1] + oy);
      for (let i = 1; i < n - 1; i++) {
        const mx = (p[i * 2] + p[i * 2 + 2]) / 2, my = (p[i * 2 + 1] + p[i * 2 + 3]) / 2;
        g.quadraticCurveTo(p[i * 2] + ox, p[i * 2 + 1] + oy, mx + ox, my + oy);
      }
      if (n > 1) g.lineTo(p[n * 2 - 2] + ox, p[n * 2 - 1] + oy);
    };
    const dash = () => Array.from({ length: 14 }, (_, i) => (i % 2 ? 0.3 + rng() * 1.1 : 1 + rng() * 4));
    const [r, gg, b] = GRAPHITE;
    g.strokeStyle = `rgb(${r},${gg},${b})`;
    g.globalAlpha = 0.55; g.lineWidth = 0.8; path(0, 0); g.stroke();
    g.setLineDash(dash()); g.globalAlpha = 0.45; g.lineWidth = 0.42; path(0.24, -0.2); g.stroke();
    g.setLineDash(dash()); g.globalAlpha = 0.35; g.lineWidth = 0.36; path(-0.2, 0.26); g.stroke();
  } else {
    // Fountain pen: the line swells where the nib moved slowly, with a little pool where it touched down.
    g.strokeStyle = `rgb(${PEN_INK})`;
    g.fillStyle = `rgb(${PEN_INK})`;
    if (n === 1) { g.beginPath(); g.arc(p[0], p[1], 0.85, 0, TAU); g.fill(); }
    let w = 1.1;
    for (let i = 1; i < n; i++) {
      const x0 = p[i * 2 - 2], y0 = p[i * 2 - 1], x1 = p[i * 2], y1 = p[i * 2 + 1];
      const d = Math.hypot(x1 - x0, y1 - y0);
      w = w * 0.6 + clamp(1.45 - d * 0.11, 0.55, 1.45) * 0.4;
      g.lineWidth = w * (i < 3 ? 1.25 : 1);
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    }
  }
  strokeCache.set(mk, { scale, canvas: cv });
  return cv;
}

function stroke(ctx, mk, scale) {
  const cv = strokeCanvas(mk, scale);
  const bb = mk.bb;
  ctx.save();
  ctx.globalAlpha = mk.tool === 'pen' ? 0.9 : 1;
  ctx.drawImage(cv, bb.x, bb.y, cv.width / scale, cv.height / scale);
  ctx.restore();
}

/** Draw one non-type mark (ctx is in page points; multiply is set here). */
export function drawPropMark(ctx, mk, scale) {
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  if (mk.k === 'd') stroke(ctx, mk, scale);
  else if (mk.s === 'ring') ring(ctx, mk);
  else if (mk.s === 'drop') drops(ctx, mk);
  else if (mk.s === 'splash') splash(ctx, mk);
  else if (mk.s === 'thumb') thumb(ctx, mk);
  else if (mk.s === 'blot') blot(ctx, mk);
  ctx.restore();
}
