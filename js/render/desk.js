// The desk: a quiet, dark, matte surface drawn procedurally.

import { mulberry32 } from '../util.js';
import { DESKS } from '../profiles.js';

/** Paint a desk surface. `size` ({ w, h, scale }) paints a small swatch instead of the whole window. */
export function paintDesk(canvas, style, dark, size) {
  const pr = Math.min(window.devicePixelRatio || 1, size ? 2 : 1.5);
  const cw = size ? size.w : innerWidth, ch = size ? size.h : innerHeight;
  const dpr = pr * (size?.scale ?? 1);
  const W = Math.max(1, Math.round(cw * pr)), H = Math.max(1, Math.round(ch * pr));
  canvas.width = W; canvas.height = H;
  canvas.style.width = cw + 'px';
  canvas.style.height = ch + 'px';
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const d = DESKS[style] || DESKS.walnut;
  const [r, g, b] = dark ? d.dark : d.light;
  const rng = mulberry32(style.length * 7919 + (dark ? 1 : 0));
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, W, H);

  if (style === 'walnut' || style === 'oak' || style === 'birch' || style === 'mahogany' || style === 'blotter') {
    // Long wavy grain lines.
    const lines = Math.round(H / (style === 'oak' ? 5 : style === 'birch' ? 7 : 3.5));
    for (let i = 0; i < lines; i++) {
      const y0 = rng() * H;
      const amp = 2 + rng() * 9 * dpr, freq = 0.002 + rng() * 0.004, ph = rng() * 6.28;
      const darkLine = rng() < 0.62;
      const a = 0.03 + rng() * (darkLine ? 0.09 : 0.05);
      ctx.strokeStyle = darkLine ? `rgba(0,0,0,${a})` : `rgba(255,220,180,${a * 0.6})`;
      ctx.lineWidth = (0.6 + rng() * 2.2) * dpr;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 24) {
        const y = y0 + Math.sin(x * freq + ph) * amp + Math.sin(x * freq * 3.1 + ph * 2) * amp * 0.3;
        x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
    if (style === 'oak') {
      for (let i = 0; i < 60; i++) {
        ctx.fillStyle = `rgba(255,230,200,${0.02 + rng() * 0.03})`;
        ctx.fillRect(rng() * W, rng() * H, (2 + rng() * 10) * dpr, 0.8 * dpr);
      }
    }
  } else if (style === 'steel') {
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
    // Laminate: fine speckle.
    const n = Math.round((W * H) / 220);
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = rng() < 0.5 ? `rgba(0,0,0,${0.06 + rng() * 0.08})` : `rgba(255,255,255,${0.025 + rng() * 0.04})`;
      ctx.fillRect(rng() * W, rng() * H, dpr, dpr);
    }
  }
  if (style === 'blotter') paintBlotter(ctx, W, H, dpr, dark, rng);
  // Matte micro-noise over everything.
  const img = ctx.getImageData(0, 0, W, H);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const n = (rng() - 0.5) * 10;
    px[i] += n; px[i + 1] += n; px[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/** A green leather desk blotter with leather corners, centred under the typing line. */
function paintBlotter(ctx, W, H, dpr, dark, rng) {
  const pw = Math.min(W * 0.86, 1500 * dpr), ph = Math.min(H * 0.78, 1000 * dpr);
  const x = (W - pw) / 2, y = H * 0.58 - ph * 0.5;
  // Shadow, then the pad.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x + 4 * dpr, y + 6 * dpr, pw, ph);
  const base = dark ? [20, 44, 32] : [36, 78, 56];
  ctx.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
  ctx.fillRect(x, y, pw, ph);
  // Leather: soft mottling and fine creases.
  for (let i = 0; i < 90; i++) {
    const cx = x + rng() * pw, cy = y + rng() * ph, r = (20 + rng() * 90) * dpr;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    const light = rng() < 0.5;
    g.addColorStop(0, light ? `rgba(120,170,130,${0.04 + rng() * 0.05})` : `rgba(0,10,5,${0.05 + rng() * 0.07})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 0.7 * dpr;
  for (let i = 0; i < 160; i++) {
    const cx = x + rng() * pw, cy = y + rng() * ph, len = (6 + rng() * 26) * dpr, a = rng() * Math.PI;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); ctx.stroke();
  }
  // Leather corners with a stitched edge.
  const c = Math.min(pw, ph) * 0.16;
  const corner = (ox, oy, sx, sy) => {
    ctx.beginPath();
    ctx.moveTo(ox, oy); ctx.lineTo(ox + sx * c, oy); ctx.lineTo(ox, oy + sy * c); ctx.closePath();
    ctx.fillStyle = dark ? '#2e1a10' : '#4a2a18';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,180,0.22)';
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
