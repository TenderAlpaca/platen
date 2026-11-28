// The zoom control in the bottom-right corner: zoom out, a slider, zoom in,
// the current zoom (click it to go back to 100 %) and "whole page".
// Ctrl+scroll, pinching and Ctrl+plus/minus do the same thing.

import { MOD, keyHint } from './shortcuts.js';
import { ZOOM_MIN } from '../render/camera.js';

const STEP = 1.25;
const fmt = (z) => {
  const p = z * 100;
  return `${p >= 1000 ? Math.round(p / 100) * 100 : p >= 200 ? Math.round(p / 10) * 10 : Math.round(p)} %`;
};

export class ZoomBar {
  constructor(app) {
    this.app = app;
    this.el = document.querySelector('#zoombar');
    this.range = this.el.querySelector('input');
    this.value = this.el.querySelector('.zb-value');
    this.outBtn = this.el.querySelector('[data-z=out]');
    this.inBtn = this.el.querySelector('[data-z=in]');
    this.outBtn.title = `Zoom out (${MOD}+−)`;
    this.inBtn.title = `Zoom in (${MOD}++)`;
    this.el.querySelector('[data-z=fit]').title = `Whole page${keyHint('fit')}`;
    this.outBtn.addEventListener('click', () => this.step(-1));
    this.inBtn.addEventListener('click', () => this.step(1));
    this.el.querySelector('[data-z=fit]').addEventListener('click', () => { app.shortcut('fit'); this.refresh(); });
    this.value.addEventListener('click', () => this.set(1));
    this.range.addEventListener('input', () => { this.dragging = true; this.set(this.fromSlider(Number(this.range.value)), true); });
    this.range.addEventListener('change', () => { this.dragging = false; this.refresh(); });
    // After a click or a drag the keyboard goes back to the paper, so typing carries on.
    this.el.addEventListener('pointerup', () => setTimeout(() => app.input.focus(), 0));
    this.el.addEventListener('pointerenter', () => app.wakeUi());
    this.refresh();
  }

  get max() { return this.app.camera.maxZoom; }

  /** The slider is logarithmic: each stretch of it multiplies the zoom by the same amount. */
  toSlider(z) { return Math.round((1000 * Math.log(z / ZOOM_MIN)) / Math.log(this.max / ZOOM_MIN)); }
  fromSlider(v) { return ZOOM_MIN * Math.pow(this.max / ZOOM_MIN, v / 1000); }

  set(z, live = false) {
    const cam = this.app.camera;
    cam.userZoomed = true;
    cam.fitPrev = null; // "Back to carriage" keeps the zoom you chose here
    cam.setZoom(z, { x: cam.vleft + cam.vw / 2, y: cam.vtop + cam.vh / 2 });
    this.refresh(live);
  }

  step(dir) { this.set(this.app.camera.zoom * Math.pow(STEP, dir)); }

  refresh() {
    const z = this.app.camera.zoom, t = fmt(z);
    if (!this.dragging) this.range.value = String(this.toSlider(z));
    this.range.setAttribute('aria-valuetext', t);
    this.value.textContent = t;
    this.outBtn.disabled = z <= ZOOM_MIN * 1.001;
    this.inBtn.disabled = z >= this.max * 0.999;
  }
}
