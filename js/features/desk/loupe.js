// The loupe: a magnified circle of the paper under the pointer.
// Mixed into Props (js/features/props.js): `this` is the Props instance.

import { clamp } from '../../util.js';
import { paintPaper } from '../../render/paper.js';
import { drawMarksRange } from '../../render/page.js';
import { TAU, LOUPE_MAGS } from './shared.js';

export const LoupeTool = {
  // ── the loupe ───────────────────────────────────────────────────────
  onSheet(x, y) {
    const pg = this.app.surface?.pg;
    if (!pg) return false;
    const p = this.app.camera.screenToPage(x, y);
    return p.x >= 0 && p.y >= 0 && p.x <= pg.w && p.y <= pg.h;
  },

  showLoupe(on) {
    const L = this.loupe;
    if (!L.el) return;
    L.el.hidden = !on;
    if (on && this.ptr) this.renderLoupe();
  },

  /** Paper and type under the pointer, magnified, drawn fresh at the lens's own resolution. */
  renderLoupe() {
    const L = this.loupe;
    if (L.raf || !L.el) return;
    L.raf = requestAnimationFrame(() => {
      L.raf = 0;
      if (this.held !== 'loupe' || !this.ptr) return;
      const app = this.app, pg = app.surface.pg, cam = app.camera;
      const D = Math.round(clamp(Math.min(innerWidth, innerHeight) * 0.3, 160, 260));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const el = L.el;
      if (el.width !== D * dpr) { el.width = el.height = D * dpr; el.style.width = el.style.height = `${D}px`; }
      const { x, y } = this.ptr;
      el.style.transform = `translate(${x - D / 2}px, ${y - D / 2}px)`;
      const mag = LOUPE_MAGS[L.mag];
      el.dataset.mag = `${mag}×`;
      const g = el.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#17130f';
      g.fillRect(0, 0, el.width, el.height);
      if (!pg) return;
      const scale = Math.min(128, cam.k * mag * dpr);
      const p = cam.screenToPage(x, y);
      const half = (D * dpr) / 2 / scale;
      const r = { x: Math.max(0, p.x - half), y: Math.max(0, p.y - half) };
      r.w = Math.min(pg.w, p.x + half) - r.x; r.h = Math.min(pg.h, p.y + half) - r.y;
      if (r.w > 0 && r.h > 0) {
        g.save();
        g.setTransform(scale, 0, 0, scale, (D * dpr) / 2 - p.x * scale, (D * dpr) / 2 - p.y * scale);
        g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip();
        const opts = app.surface.opts || {};
        paintPaper(g, pg, r, scale, opts.carbon ? 'onion' : pg.paper);
        if (opts.carbon) app.ink.carbonHandling(g, pg);
        drawMarksRange(app.ink, g, pg, scale, 0, pg.marks.length, opts, r);
        g.restore();
      }
      // The glass: darker towards the rim, a highlight up top.
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const v = g.createRadialGradient(D / 2, D / 2, D * 0.3, D / 2, D / 2, D / 2);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(20,14,8,0.32)');
      g.fillStyle = v;
      g.fillRect(0, 0, D, D);
      const hl = g.createLinearGradient(0, 0, 0, D * 0.5);
      hl.addColorStop(0, 'rgba(255,255,255,0.16)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = hl;
      g.beginPath(); g.ellipse(D * 0.42, D * 0.2, D * 0.3, D * 0.12, -0.35, 0, TAU); g.fill();
    });
  },
};
