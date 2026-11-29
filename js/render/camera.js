// Carriage follow, look mode and zoom. The page layer is moved only through
// CSS transform: translate3d; page canvases never change position in pixels.

import { clamp, easeOutCubic, easeInOutCubic, prefersReducedMotion } from '../util.js';

export const BASE_K = 1.5; // CSS px per point at 100 % zoom
export const ZOOM_MIN = 0.5;

function springStep(x, v, target, omega, dt) {
  const f = 1 + 2 * dt * omega, oo = omega * omega, hoo = dt * oo, hhoo = dt * hoo;
  const inv = 1 / (f + hhoo);
  return [(f * x + dt * v + hhoo * target) * inv, (v + hoo * (target - x)) * inv];
}

export class Camera {
  constructor(app, world) {
    this.app = app;
    this.world = world;
    this.zoom = 1;
    this.kind = 'typebar';
    this.car = { x: 0, y: 0 };
    // Where the view centres, relative to the carriage (page points). Zero except far zoomed in,
    // where it frames the letter just typed rather than the empty cell the next one goes into.
    this.aim = { x: 0, y: 0 };
    this.cam = { x: 0, y: 0, vx: 0, vy: 0 };
    this.el = { x: 0, v: 0 };
    this.look = { x: 0, y: 0 };
    this.tweens = {};
    this.page = { w: 595, h: 842 };
    this.fitPrev = null;
    this.vw = innerWidth; this.vh = innerHeight; this.vtop = 0; this.vleft = 0;
    this.lastT = performance.now();
    this.moving = true;
    this.resize();
  }

  get k() { return BASE_K * this.zoom; }
  /** Closest zoom: one letter (about 7 × 9 points) a little bigger than the screen. */
  get maxZoom() { return Math.max(4, (1.25 * Math.min(this.vw / 7.2, this.vh / 9)) / BASE_K); }
  get reduced() { return this.app.reducedMotion; }

  resize() {
    const vv = window.visualViewport;
    this.vw = vv ? vv.width : innerWidth;
    this.vh = vv ? vv.height : innerHeight;
    this.vtop = vv ? vv.offsetTop : 0;
    this.vleft = vv ? vv.offsetLeft : 0;
    this.moving = true;
  }

  /**
   * Fixed print point on screen: horizontally centred, ~58 % down the (visual) viewport. With a
   * phone's keyboard up it sits lower, so more of what you've typed shows above it.
   */
  strikePoint() {
    return { x: this.vleft + this.vw / 2, y: this.vtop + this.vh * (this.app.touchKeys?.up ? 0.68 : 0.58) };
  }

  setPage(pg) { this.page = { w: pg.w, h: pg.h }; this.moving = true; }
  setKind(kind) { this.kind = kind; this.moving = true; }

  /**
   * Move the carriage target (cell centre x, baseline y, in points).
   * opts: { instant, returnMs, feedMs, moveMs }
   */
  setAim(x, y) { this.aim.x = x; this.aim.y = y; }

  setCarriage(x, y, opts = {}) {
    const now = performance.now();
    const prevX = this.car.x, prevY = this.car.y + (this.prevAimY ?? 0);
    this.car.x = x; this.car.y = y;
    this.prevAimY = this.aim.y;
    const tx = x + this.aim.x, ty = y + this.aim.y;
    this.moving = true;
    if (opts.instant || this.reduced) {
      this.cam.x = this.kind === 'element' ? this.elementCamTarget(x, true) : tx;
      this.cam.y = ty; this.cam.vx = this.cam.vy = 0;
      this.el.x = x; this.el.v = 0;
      delete this.tweens.x; delete this.tweens.y; delete this.tweens.el;
      return;
    }
    if (opts.returnMs) {
      const dur = opts.returnMs;
      if (this.kind === 'element') this.tweens.el = { from: this.el.x, to: x, t0: now, dur, ease: easeInOutCubic };
      else this.tweens.x = { from: this.cam.x, to: tx, t0: now, dur, ease: easeInOutCubic };
    } else if (opts.moveMs) {
      if (this.kind === 'element') this.tweens.el = { from: this.el.x, to: x, t0: now, dur: opts.moveMs, ease: easeOutCubic };
      else this.tweens.x = { from: this.cam.x, to: tx, t0: now, dur: opts.moveMs, ease: easeOutCubic };
    }
    if (ty !== prevY) {
      const dur = opts.feedMs ?? 110;
      this.tweens.y = { from: this.cam.y, to: ty, t0: now, dur, ease: easeOutCubic };
    }
    void prevX;
  }

  elementCamTarget(elX, snap) {
    if (this.aim.x) return elX + this.aim.x;
    const k = this.k;
    const W = this.page.w;
    if (W * k <= this.vw - 24) return W / 2;
    // Dead-zone follow: keep the element within the middle of the screen.
    const S = this.strikePoint();
    const cur = snap ? elX : this.cam.x;
    const sx = S.x + (elX - cur) * k;
    const lo = this.vleft + this.vw * 0.28, hi = this.vleft + this.vw * 0.72;
    if (sx < lo) return elX - (lo - S.x) / k;
    if (sx > hi) return elX - (hi - S.x) / k;
    return cur;
  }

  isLooking() { return Math.abs(this.look.x) > 1.5 || Math.abs(this.look.y) > 1.5 || this.fitPrev != null || !!this.tweens.look; }

  lookBy(dx, dy) {
    delete this.tweens.look;
    this.look.x += dx; this.look.y += dy;
    this.clampLook();
    this.moving = true;
    this.app.onLookChange?.(this.isLooking());
  }

  clampLook() {
    const k = this.k, S = this.strikePoint();
    const tx = S.x - this.cam.x * k, ty = S.y - this.cam.y * k;
    const W = this.page.w * k, H = this.page.h * k;
    const keep = 80;
    // Page screen rect: [tx + look.x, tx + look.x + W]; keep at least `keep` px on screen.
    this.look.x = clamp(this.look.x, keep - W - tx, this.vw - keep - tx);
    this.look.y = clamp(this.look.y, keep - H - ty, this.vh - keep - ty);
  }

  setZoom(z, around) {
    z = clamp(z, ZOOM_MIN, this.maxZoom);
    if (Math.abs(z - this.zoom) < 1e-4) return;
    const S = this.strikePoint();
    if (around && this.isLooking()) {
      // Keep the page point under the cursor fixed.
      const p = this.screenToPage(around.x, around.y);
      this.zoom = z;
      const k = this.k;
      this.look.x = around.x - (S.x - this.cam.x * k) - p.x * k;
      this.look.y = around.y - (S.y - this.cam.y * k) - p.y * k;
    } else {
      this.zoom = z;
    }
    this.clampLook();
    this.moving = true;
    this.app.onZoom?.(this.k);
  }

  /** The whole page on screen. `room` keeps space clear (px) on any side, e.g. under a bar or beside a panel. */
  fit(room = {}) {
    const top = room.top ?? 32, bottom = room.bottom ?? 32, left = room.left ?? 32, right = room.right ?? 32;
    const aw = Math.max(100, this.vw - left - right), ah = Math.max(100, this.vh - top - bottom);
    const z = clamp(Math.min(ah / (this.page.h * BASE_K), aw / (this.page.w * BASE_K)), ZOOM_MIN, this.maxZoom);
    if (this.fitPrev == null) this.fitPrev = this.zoom;
    this.zoom = z;
    const k = this.k, S = this.strikePoint();
    this.look.x = this.vleft + left + aw / 2 - (S.x - this.cam.x * k) - (this.page.w / 2) * k;
    this.look.y = this.vtop + top + ah / 2 - (S.y - this.cam.y * k) - (this.page.h / 2) * k;
    delete this.tweens.look;
    this.moving = true;
    this.app.onZoom?.(this.k);
    this.app.onLookChange?.(true);
  }

  /** Animate back to the strike point (250 ms ease-out). Resolves when there. */
  backToCarriage(ms = 250) {
    if (!this.isLooking()) return Promise.resolve();
    const z0 = this.zoom, z1 = this.fitPrev ?? this.zoom;
    this.fitPrev = null;
    if (this.reduced) {
      this.look.x = this.look.y = 0;
      this.zoom = z1;
      this.app.onZoom?.(this.k);
      this.app.onLookChange?.(false);
      this.moving = true;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.tweens.look = { fromX: this.look.x, fromY: this.look.y, z0, z1, t0: performance.now(), dur: ms, done: resolve };
      this.moving = true;
    });
  }

  screenToPage(sx, sy) {
    const k = this.k, S = this.strikePoint();
    const tx = S.x - this.cam.x * k + this.look.x, ty = S.y - this.cam.y * k + this.look.y;
    return { x: (sx - tx) / k, y: (sy - ty) / k };
  }

  pageToScreen(px, py) {
    const k = this.k, S = this.strikePoint();
    return { x: S.x - this.cam.x * k + this.look.x + px * k, y: S.y - this.cam.y * k + this.look.y + py * k };
  }

  /** Screen position of the type guide / element (where the hammer draws). */
  strikeScreen() {
    const S = this.strikePoint();
    if (this.kind === 'element') {
      return { x: S.x + (this.el.x - this.cam.x) * this.k + this.look.x, y: S.y + (this.car.y - this.cam.y) * this.k + this.look.y };
    }
    return { x: S.x + this.look.x, y: S.y + this.look.y };
  }

  frame(now) {
    const dt = Math.min(0.05, (now - this.lastT) / 1000);
    this.lastT = now;
    let active = this.moving;
    const tw = this.tweens;
    // Element travel (Selectric) or paper slide (typebar).
    if (this.kind === 'element') {
      if (tw.el) {
        const p = clamp((now - tw.el.t0) / tw.el.dur, 0, 1);
        this.el.x = tw.el.from + (tw.el.to - tw.el.from) * tw.el.ease(p);
        if (p >= 1) delete tw.el;
        active = true;
      } else if (Math.abs(this.el.x - this.car.x) > 0.01 || Math.abs(this.el.v) > 0.01) {
        [this.el.x, this.el.v] = springStep(this.el.x, this.el.v, this.car.x, 70, dt);
        active = true;
      } else this.el.x = this.car.x;
      const target = this.elementCamTarget(this.el.x, false);
      if (Math.abs(this.cam.x - target) > 0.01 || Math.abs(this.cam.vx) > 0.01) {
        [this.cam.x, this.cam.vx] = springStep(this.cam.x, this.cam.vx, target, 14, dt);
        active = true;
      }
    } else if (tw.x) {
      const p = clamp((now - tw.x.t0) / tw.x.dur, 0, 1);
      this.cam.x = tw.x.from + (tw.x.to - tw.x.from) * tw.x.ease(p);
      this.cam.vx = 0;
      if (p >= 1) { delete tw.x; this.cam.x = tw.x?.to ?? this.cam.x; }
      active = true;
    } else if (Math.abs(this.cam.x - (this.car.x + this.aim.x)) > 0.005 || Math.abs(this.cam.vx) > 0.01) {
      const tx = this.car.x + this.aim.x;
      [this.cam.x, this.cam.vx] = springStep(this.cam.x, this.cam.vx, tx, 62, dt);
      if (Math.abs(this.cam.x - tx) < 0.005 && Math.abs(this.cam.vx) < 0.05) { this.cam.x = tx; this.cam.vx = 0; }
      active = true;
    }
    if (tw.y) {
      const p = clamp((now - tw.y.t0) / tw.y.dur, 0, 1);
      this.cam.y = tw.y.from + (tw.y.to - tw.y.from) * tw.y.ease(p);
      if (p >= 1) delete tw.y;
      active = true;
    } else if (Math.abs(this.cam.y - (this.car.y + this.aim.y)) > 0.005) {
      const ty = this.car.y + this.aim.y;
      [this.cam.y, this.cam.vy] = springStep(this.cam.y, this.cam.vy, ty, 40, dt);
      if (Math.abs(this.cam.y - ty) < 0.005) { this.cam.y = ty; this.cam.vy = 0; }
      active = true;
    }
    if (tw.look) {
      const L = tw.look;
      const p = clamp((now - L.t0) / L.dur, 0, 1);
      const e = easeOutCubic(p);
      this.look.x = L.fromX * (1 - e);
      this.look.y = L.fromY * (1 - e);
      const z = L.z0 + (L.z1 - L.z0) * e;
      if (Math.abs(z - this.zoom) > 1e-4) { this.zoom = z; this.app.onZoom?.(this.k, true); }
      if (p >= 1) {
        delete tw.look; this.look.x = this.look.y = 0; this.zoom = L.z1;
        this.app.onZoom?.(this.k);
        this.app.onLookChange?.(false);
        L.done();
      }
      active = true;
    }
    if (active) this.apply();
    this.moving = false;
    return active;
  }

  apply() {
    const k = this.k, S = this.strikePoint();
    const tx = S.x - this.cam.x * k + this.look.x;
    const ty = S.y - this.cam.y * k + this.look.y;
    this.tx = tx; this.ty = ty;
    this.world.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
  }

  visibleRect() {
    const k = this.k;
    return { x: (this.vleft - this.tx) / k, y: (this.vtop - this.ty) / k, w: this.vw / k, h: this.vh / k };
  }
}

export { prefersReducedMotion };
