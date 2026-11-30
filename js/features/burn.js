// Burning a sheet: it catches where the flame touched it, and the fire creeps out from there —
// the paper browns ahead of it, a glowing edge eats through, flames lick up from the edge,
// smoke and ash drift off — until there's nothing left.
//
// The sheet itself (whatever element shows it) is hidden while this canvas draws a picture of
// it burning, over everything on the desk.

import { clamp, mulberry32, makeCanvas } from '../util.js';

/** Cells across the sheet: fine enough for a ragged edge, coarse enough to work out every frame. */
const GW = 150;

export class Burn {
  constructor(app) {
    this.app = app;
    this.cv = document.createElement('canvas');
    this.cv.id = 'burn';
    this.cv.setAttribute('aria-hidden', 'true');
    this.cv.hidden = true;
    document.querySelector('#loupe')?.after(this.cv);
    this.running = false;
  }

  /**
   * Burn the picture `snap` of a sheet shown by `host`, from `origin` (screen px).
   * Resolves when it's ash. `host` is hidden meanwhile; the caller decides when it comes back.
   */
  run({ host, snap, origin, seed = (Math.random() * 4294967296) >>> 0, over = false }) {
    if (this.running) return Promise.resolve(false);
    this.running = true;
    const r = host.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const cv = this.cv, g = cv.getContext('2d');
    cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr);
    cv.style.width = `${innerWidth}px`; cv.style.height = `${innerHeight}px`;
    cv.style.zIndex = over ? '70' : ''; // over your files, when it's burnt from there
    cv.hidden = false;
    host.style.visibility = 'hidden';
    // When each cell catches: distance from where it was lit, made ragged by noise.
    const GH = Math.max(8, Math.round(GW * r.height / Math.max(1, r.width)));
    const rng = mulberry32(seed);
    const coarse = new Float32Array((GW / 10 + 2) * (GH / 10 + 2)).map(() => rng());
    const cw = Math.floor(GW / 10) + 2;
    const smooth = (x, y) => {
      const fx = x / 10, fy = y / 10, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy;
      const a = coarse[iy * cw + ix], b = coarse[iy * cw + ix + 1], c = coarse[(iy + 1) * cw + ix], d = coarse[(iy + 1) * cw + ix + 1];
      const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      return (a * (1 - su) + b * su) * (1 - sv) + (c * (1 - su) + d * su) * sv;
    };
    const ox = clamp((origin.x - r.left) / r.width, 0, 1) * GW, oy = clamp((origin.y - r.top) / r.height, 0, 1) * GH;
    const T = new Float32Array(GW * GH);
    let maxT = 0;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const d = Math.hypot(x - ox, (y - oy) * 0.92) / GW; // a little faster up and down the sheet
      const t = d * (0.75 + 0.6 * smooth(x, y)) + rng() * 0.012;
      T[y * GW + x] = t;
      if (t > maxT) maxT = t;
    }
    // Seconds per sheet-width: the whole sheet goes in about five seconds, wherever it was lit.
    const speed = maxT / (this.app.reducedMotion ? 1.2 : 4.6);
    const mask = makeCanvas(GW, GH), mg = mask.getContext('2d'), md = mg.createImageData(GW, GH);
    const charC = makeCanvas(GW, GH), cg = charC.getContext('2d'), cd = cg.createImageData(GW, GH);
    const emberC = makeCanvas(GW, GH), eg = emberC.getContext('2d'), ed = eg.createImageData(GW, GH);
    const paper = makeCanvas(Math.max(1, Math.round(r.width * dpr)), Math.max(1, Math.round(r.height * dpr)));
    const pg = paper.getContext('2d');
    const flames = [], smoke = [], ash = [];
    const sx = (x) => r.left + (x / GW) * r.width, sy = (y) => r.top + (y / GH) * r.height;
    this.app.audio.burn((maxT / speed) * 1000 + 600);
    const t0 = performance.now();
    return new Promise((resolve) => {
      let last = t0;
      const frame = (now) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const t = ((now - t0) / 1000) * speed;
        const burning = [];
        let left = 0;
        for (let i = 0; i < GW * GH; i++) {
          const d = t - T[i]; // how long since the fire reached this cell (in sheet-widths)
          const j = i * 4;
          // Browning ahead of the fire, charring as it arrives, gone behind it.
          const scorch = clamp((d + 0.06) / 0.06, 0, 1);
          const gone = d > 0.012;
          md.data[j + 3] = gone ? 0 : 255;
          cd.data[j] = 34; cd.data[j + 1] = 20; cd.data[j + 2] = 10;
          cd.data[j + 3] = gone ? 0 : Math.round(255 * Math.pow(scorch, 1.6) * 0.96);
          const ember = d > -0.004 && d < 0.014 ? 1 - Math.abs(d - 0.005) / 0.009 : 0;
          ed.data[j] = 255; ed.data[j + 1] = 70 + Math.round(ember * ember * 150); ed.data[j + 2] = 18;
          ed.data[j + 3] = Math.round(clamp(ember, 0, 1) * 255);
          if (ember > 0.5 && Math.random() < 0.02) burning.push(i);
          if (!gone) left++;
          else if (d < 0.02 && Math.random() < 0.004) ash.push({ x: sx(i % GW), y: sy(Math.floor(i / GW)), vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 40, s: 1 + Math.random() * 3, a: 1, r: Math.random() * 6 });
        }
        mg.putImageData(md, 0, 0); cg.putImageData(cd, 0, 0); eg.putImageData(ed, 0, 0);
        // The paper that's left: the sheet, cut to what hasn't burnt, browned and charred at the edge.
        pg.globalCompositeOperation = 'source-over';
        pg.clearRect(0, 0, paper.width, paper.height);
        pg.imageSmoothingEnabled = true;
        pg.drawImage(snap, 0, 0, paper.width, paper.height);
        pg.globalCompositeOperation = 'destination-in';
        pg.drawImage(mask, 0, 0, paper.width, paper.height);
        pg.globalCompositeOperation = 'source-atop';
        pg.drawImage(charC, 0, 0, paper.width, paper.height);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, cv.width, cv.height);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.save();
        g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 24; g.shadowOffsetY = 10;
        g.drawImage(paper, r.left, r.top, r.width, r.height);
        g.restore();
        // The glowing edge, and its glow on everything around.
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.imageSmoothingEnabled = true;
        g.filter = 'blur(7px)';
        g.globalAlpha = 0.65;
        g.drawImage(emberC, r.left, r.top, r.width, r.height);
        g.filter = 'none';
        g.globalAlpha = 1;
        g.drawImage(emberC, r.left, r.top, r.width, r.height);
        g.restore();
        // Flames lick up from the edge; smoke rises; ash drifts.
        for (const i of burning) {
          if (flames.length > 140) break;
          flames.push({ x: sx(i % GW), y: sy(Math.floor(i / GW)), h: 10 + Math.random() * 26, w: 4 + Math.random() * 7, life: 0, max: 0.35 + Math.random() * 0.4, ph: Math.random() * 6 });
          if (Math.random() < 0.3 && smoke.length < 90) smoke.push({ x: sx(i % GW), y: sy(Math.floor(i / GW)), r: 6 + Math.random() * 10, a: 0.22, vx: (Math.random() - 0.5) * 10, vy: -26 - Math.random() * 24 });
        }
        g.save();
        for (const s of smoke) {
          s.x += s.vx * dt; s.y += s.vy * dt; s.r += 18 * dt; s.a -= 0.09 * dt;
          if (s.a <= 0) continue;
          const sg = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r);
          sg.addColorStop(0, `rgba(70,66,62,${s.a})`); sg.addColorStop(1, 'rgba(70,66,62,0)');
          g.fillStyle = sg; g.beginPath(); g.arc(s.x, s.y, s.r, 0, Math.PI * 2); g.fill();
        }
        g.globalCompositeOperation = 'lighter';
        for (const f of flames) {
          f.life += dt;
          const k = f.life / f.max;
          if (k >= 1) continue;
          const flick = Math.sin(now / 60 + f.ph) * 2;
          const h = f.h * (1 - Math.abs(k - 0.35) * 1.2), w = f.w * (1 - k * 0.6);
          if (h <= 0) continue;
          const fg = g.createLinearGradient(f.x, f.y, f.x, f.y - h);
          fg.addColorStop(0, `rgba(255,180,60,${0.85 * (1 - k)})`);
          fg.addColorStop(0.45, `rgba(255,110,25,${0.6 * (1 - k)})`);
          fg.addColorStop(1, 'rgba(255,60,10,0)');
          g.fillStyle = fg;
          g.beginPath();
          g.moveTo(f.x - w / 2, f.y);
          g.quadraticCurveTo(f.x - w * 0.6 + flick, f.y - h * 0.5, f.x + flick * 1.5, f.y - h);
          g.quadraticCurveTo(f.x + w * 0.6 + flick, f.y - h * 0.5, f.x + w / 2, f.y);
          g.closePath(); g.fill();
        }
        g.restore();
        g.save();
        for (const a of ash) {
          a.x += a.vx * dt; a.y += a.vy * dt; a.vy += 25 * dt; a.vx *= 0.98; a.r += dt * 3; a.a -= 0.4 * dt;
          if (a.a <= 0) continue;
          g.globalAlpha = a.a;
          g.fillStyle = '#1b1612';
          g.save(); g.translate(a.x, a.y); g.rotate(a.r); g.fillRect(-a.s, -a.s * 0.6, a.s * 2, a.s * 1.2); g.restore();
        }
        g.restore();
        // Keep the lists short.
        if (flames.length > 300) flames.splice(0, flames.length - 300);
        const live = (x) => x.a > 0;
        if (smoke.length > 120) smoke.splice(0, smoke.length - 120);
        if (left > 0 || flames.some((f) => f.life < f.max) || smoke.some(live) || ash.some(live)) {
          requestAnimationFrame(frame);
          return;
        }
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, cv.width, cv.height);
        cv.hidden = true;
        this.running = false;
        resolve(true);
      };
      requestAnimationFrame(frame);
    });
  }
}
