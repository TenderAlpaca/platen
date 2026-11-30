// Tiled page surface. Strikes are stamped incrementally onto the tiles they
// touch; full re-renders (load, zoom, DPR change) are time-sliced in ~8 ms
// chunks while a paper-only placeholder shows.

import { makeCanvas, hashBytes, nextSlice } from '../util.js';
import { paintPaper, paperBaseCss } from './paper.js';
import { markBBox, isPunched } from '../model.js';
import { PAPERS } from '../profiles.js';

const TILE_PX = 1024;
const SLICE_MS = 8;
const MAX_SCALE = 128; // px per point: enough for one letter to fill the screen

function intersects(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** Draw paper + marks [from, to) of a page onto a ctx (pt→px transform already set). */
export function drawMarksRange(ink, ctx, pg, scale, from, to, opts, clipRect) {
  for (let i = from; i < to; i++) {
    const mk = pg.marks[i];
    if (clipRect && !intersects(markBBox(mk), clipRect)) continue;
    ink.drawMark(ctx, mk, pg, scale, opts);
  }
}

export class PageSurface {
  /**
   * @param {object} app
   * @param {HTMLElement} host the #sheet element
   */
  constructor(app, host) {
    this.app = app;
    this.ink = app.ink;
    this.host = host;
    this.layer = document.createElement('div');
    this.layer.className = 'tiles';
    host.querySelector('.tiles-slot').append(this.layer);
    this.pg = null;
    this.k = 1.5;
    this.scale = 3;
    this.tiles = new Map();
    this.queue = [];
    this.running = false;
    this.opts = {};
    this.gen = 0;
    this.oldLayer = null;
    this.visibleRect = null;
  }

  /** Show a page (live or a replay/browse view). */
  setPage(pg, opts = {}) {
    const same = this.pg === pg && this.opts.carbon === !!opts.carbon;
    this.pg = pg;
    this.opts = { carbon: !!opts.carbon, carbonColor: opts.carbonColor };
    if (!same) this.resetTiles(true);
    this.host.style.width = `${pg.w * this.k}px`;
    this.host.style.height = `${pg.h * this.k}px`;
    const type = this.opts.carbon ? 'onion' : pg.paper;
    const onion = PAPERS[type]?.onion && !this.opts.carbon;
    // Onionskin is see-through and punched paper has holes: let the desk show behind them.
    this.host.style.background = onion || (!this.opts.carbon && isPunched(pg)) || PAPERS[type]?.holes ? 'transparent' : paperBaseCss(type);
    this.host.classList.toggle('onion', !!onion);
  }

  /** Rebind after the page object was replaced (e.g. undo rebuilt the state). */
  rebind(pg) { this.pg = pg; }

  /**
   * Zoom: tiles stretch immediately (CSS), and re-render at the new
   * resolution once the zoom settles. The old tiles stay visible meanwhile.
   */
  setZoom(k, dpr, transient) {
    const scale = Math.min(MAX_SCALE, k * dpr);
    this.k = k;
    if (this.pg) {
      this.host.style.width = `${this.pg.w * k}px`;
      this.host.style.height = `${this.pg.h * k}px`;
    }
    this.layout();
    clearTimeout(this.zoomTimer);
    if (Math.abs(scale - this.scale) < 1e-3) return;
    this.zoomTimer = setTimeout(() => {
      this.scale = scale;
      this.resetTiles(false);
    }, transient ? 260 : 140);
  }

  resetTiles(dropOld) {
    this.gen++;
    for (const t of this.tiles.values()) t.dead = true;
    this.tiles.clear();
    this.queue = [];
    if (dropOld) {
      this.layer.replaceChildren();
      if (this.oldLayer) { this.oldLayer.remove(); this.oldLayer = null; }
    } else {
      if (this.oldLayer) this.oldLayer.remove();
      this.oldLayer = this.layer;
      this.oldLayer.classList.add('stale');
      this.oldLayer.dataset.k = String(this.k);
      this.layer = document.createElement('div');
      this.layer.className = 'tiles';
      this.host.querySelector('.tiles-slot').append(this.layer);
    }
    this._layerK = this.k;
    this.layout();
    this.ensureTiles();
  }

  layout() {
    if (this.oldLayer) {
      const ok = parseFloat(this.oldLayer.dataset.k) || this.k;
      this.oldLayer.style.transform = `scale(${this.k / ok})`;
    }
    for (const t of this.tiles.values()) this.placeTile(t);
  }

  placeTile(t) {
    const s = t.canvas.style;
    s.left = `${t.x * this.k}px`;
    s.top = `${t.y * this.k}px`;
    s.width = `${t.w * this.k}px`;
    s.height = `${t.h * this.k}px`;
  }

  tilePt() { return TILE_PX / this.scale; }

  /** Visible rect in page points; tiles outside it may be dropped when zoomed in. */
  setVisible(rect) {
    this.visibleRect = rect;
    this.ensureTiles();
  }

  ensureTiles() {
    const pg = this.pg;
    if (!pg) return;
    const tp = this.tilePt();
    const nx = Math.ceil(pg.w / tp), ny = Math.ceil(pg.h / tp);
    const total = nx * ny;
    const vr = this.visibleRect;
    const margin = tp * 0.6;
    // Only the tiles on (or near) screen; zoomed far in, the page is tens of thousands of tiles.
    let tx0 = 0, tx1 = nx - 1, ty0 = 0, ty1 = ny - 1;
    if (total > 12 && vr) {
      tx0 = Math.max(0, Math.floor((vr.x - margin) / tp)); tx1 = Math.min(nx - 1, Math.floor((vr.x + vr.w + margin) / tp));
      ty0 = Math.max(0, Math.floor((vr.y - margin) / tp)); ty1 = Math.min(ny - 1, Math.floor((vr.y + vr.h + margin) / tp));
    }
    const want = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const r = { x: tx * tp, y: ty * tp, w: Math.min(tp, pg.w - tx * tp), h: Math.min(tp, pg.h - ty * tp) };
      want.push({ key: `${tx},${ty}`, r });
    }
    const keys = new Set(want.map((w) => w.key));
    for (const [k, t] of this.tiles) if (!keys.has(k)) { t.dead = true; t.canvas.remove(); this.tiles.delete(k); }
    // Prioritize tiles near the visible centre.
    const cx = vr ? vr.x + vr.w / 2 : pg.w / 2, cy = vr ? vr.y + vr.h / 2 : pg.h / 2;
    want.sort((a, b) => Math.hypot(a.r.x + a.r.w / 2 - cx, a.r.y + a.r.h / 2 - cy) - Math.hypot(b.r.x + b.r.w / 2 - cx, b.r.y + b.r.h / 2 - cy));
    for (const { key, r } of want) {
      if (this.tiles.has(key)) continue;
      const canvas = makeCanvas(Math.ceil(r.w * this.scale), Math.ceil(r.h * this.scale));
      canvas.className = 'tile';
      const t = { key, x: r.x, y: r.y, w: r.w, h: r.h, canvas, ctx: canvas.getContext('2d'), drawn: 0, ready: false, dead: false, gen: this.gen };
      this.placeTile(t);
      this.tiles.set(key, t);
      this.queue.push(t);
    }
    this.pump();
  }

  _beginTile(t) {
    const ctx = t.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, t.canvas.width, t.canvas.height);
    ctx.setTransform(this.scale, 0, 0, this.scale, -t.x * this.scale, -t.y * this.scale);
    paintPaper(ctx, this.pg, { x: t.x, y: t.y, w: t.w, h: t.h }, this.scale, this.opts.carbon ? 'onion' : this.pg.paper);
    if (this.opts.carbon) this.ink.carbonHandling(ctx, this.pg);
    t.drawn = 0;
    t.started = true;
  }

  pump() {
    if (this.running) return;
    this.running = true;
    const run = () => {
      const t0 = performance.now();
      while (this.queue.length && performance.now() - t0 < SLICE_MS) {
        const t = this.queue[0];
        if (t.dead || t.gen !== this.gen) { this.queue.shift(); continue; }
        if (!t.started) this._beginTile(t);
        const pg = this.pg;
        const rect = { x: t.x, y: t.y, w: t.w, h: t.h };
        while (t.drawn < pg.marks.length && performance.now() - t0 < SLICE_MS) {
          const mk = pg.marks[t.drawn];
          if (intersects(markBBox(mk), rect)) this.ink.drawMark(t.ctx, mk, pg, this.scale, this.opts);
          t.drawn++;
        }
        if (t.drawn >= pg.marks.length) {
          t.ready = true;
          this.queue.shift();
          this.layer.append(t.canvas);
          if (!this.queue.length && this.oldLayer) { this.oldLayer.remove(); this.oldLayer = null; }
        }
      }
      if (this.queue.length) requestAnimationFrame(run);
      else { this.running = false; this.app.onSurfaceIdle?.(); }
    };
    requestAnimationFrame(run);
  }

  get busy() { return this.queue.length > 0; }

  /** Incremental: stamp a newly appended mark onto ready tiles. */
  stamp() { this.catchUp(); }

  /** Catch ready tiles up to the page's current mark count (used after batch appends). */
  catchUp() {
    for (const t of this.tiles.values()) {
      if (!t.ready) continue;
      const rect = { x: t.x, y: t.y, w: t.w, h: t.h };
      for (let i = t.drawn; i < this.pg.marks.length; i++) {
        const mk = this.pg.marks[i];
        if (intersects(markBBox(mk), rect)) this.ink.drawMark(t.ctx, mk, this.pg, this.scale, this.opts);
      }
      t.drawn = this.pg.marks.length;
    }
  }

  restartTile(t) {
    t.ready = false; t.started = false; t.drawn = 0;
    if (!this.queue.includes(t)) this.queue.unshift(t);
    this.pump();
  }

  /** Re-render regions (page points) after marks were removed (undo). */
  region(rects) {
    for (const t of this.tiles.values()) {
      if (!t.ready) { this.restartTile(t); continue; }
      for (const r0 of rects) {
        if (!intersects(r0, t)) continue;
        const ctx = t.ctx;
        // Snap the region to whole device pixels so paper patterns line up exactly.
        const s = this.scale;
        const px0 = Math.floor((r0.x - t.x) * s), py0 = Math.floor((r0.y - t.y) * s);
        const px1 = Math.ceil((r0.x + r0.w - t.x) * s), py1 = Math.ceil((r0.y + r0.h - t.y) * s);
        const r = { x: t.x + px0 / s, y: t.y + py0 / s, w: (px1 - px0) / s, h: (py1 - py0) / s };
        ctx.save();
        ctx.setTransform(s, 0, 0, s, -t.x * s, -t.y * s);
        ctx.beginPath();
        ctx.rect(r.x, r.y, r.w, r.h);
        ctx.clip();
        paintPaper(ctx, this.pg, r, s, this.opts.carbon ? 'onion' : this.pg.paper);
        if (this.opts.carbon) this.ink.carbonHandling(ctx, this.pg);
        drawMarksRange(this.ink, ctx, this.pg, s, 0, this.pg.marks.length, this.opts, r);
        ctx.restore();
      }
      t.drawn = this.pg.marks.length;
    }
  }

  /** Re-render every tile from scratch (time-sliced). */
  refresh() { this.resetTiles(false); }

  /**
   * Render a whole page offscreen (export, thumbnails, hashing). Time-sliced.
   * @returns {Promise<HTMLCanvasElement>}
   */
  static async renderFull(ink, pg, scale, opts = {}) {
    const W = Math.ceil(pg.w * scale), H = Math.ceil(pg.h * scale);
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d', { willReadFrequently: !!opts.readback });
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (opts.inkOnly) {
      // transparent background
    } else if (opts.transparent) {
      // Ink only, but still composited as if on white so multiply keeps its colour.
    } else {
      paintPaper(ctx, pg, { x: 0, y: 0, w: pg.w, h: pg.h }, scale, opts.carbon ? 'onion' : pg.paper);
      if (opts.carbon) ink.carbonHandling(ctx, pg);
    }
    let t0 = performance.now();
    const n = opts.upTo ?? pg.marks.length;
    for (let i = 0; i < n; i++) {
      const mk = pg.marks[i];
      if ((opts.inkOnly || opts.transparent) && mk.k !== 's') continue;
      // Ink only (for a transparent export): no relief, which would draw on nothing.
      ink.drawMark(ctx, mk, pg, scale, opts.inkOnly || opts.transparent ? { ...opts, flat: true } : opts);
      if (!opts.sync && performance.now() - t0 > SLICE_MS) { await nextSlice(); t0 = performance.now(); }
    }
    return c;
  }

  /** Hash of a page rendered at a fixed scale (for the determinism check). */
  static async pageHash(ink, pg, scale = 1) {
    const c = await PageSurface.renderFull(ink, pg, scale, { readback: true });
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    return hashBytes(d);
  }
}
