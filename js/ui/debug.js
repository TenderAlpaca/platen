// Debug overlay (Alt+Shift+D): FPS, dropped frames, event count, storage
// backend, audio latency, voices, render queue and a page-hash check.

import { el } from '../util.js';
import { PageSurface } from '../render/page.js';

export class Debug {
  constructor(app) {
    this.app = app;
    this.el = document.querySelector('#debug');
    this.out = el('pre', { class: 'dbg' });
    this.hashOut = el('span', { class: 'dbg-hash' });
    this.el.append(this.out, el('div', { class: 'dbg-row' }, el('button', { class: 'btn small', type: 'button', onclick: () => this.hash() }, 'Hash page'), this.hashOut));
    this.frames = [];
    this.dropped = 0;
    this.visible = false;
    this.lastT = 0;
  }

  toggle() {
    this.visible = !this.visible;
    this.el.hidden = !this.visible;
    this.dropped = 0;
    this.jsMax = 0;
  }

  frame(now, jsMs = 0) {
    this.js = this.js ? this.js * 0.9 + jsMs * 0.1 : jsMs;
    this.jsMax = Math.max(this.jsMax || 0, jsMs);
    if (this.lastT && now - this.lastT > 25) this.dropped++;
    this.lastT = now;
    this.frames.push(now);
    while (this.frames.length && now - this.frames[0] > 1000) this.frames.shift();
    if (!this.visible || (this.frames.length % 15)) return;
    const app = this.app;
    const S = app.state;
    this.out.textContent = [
      `FPS        ${this.frames.length}`,
      `dropped    ${this.dropped}   js/frame ${this.js.toFixed(2)} ms (max ${(this.jsMax || 0).toFixed(1)})`,
      `events     ${app.doc.events.length.toLocaleString('en-GB')} (${app.deriv.eff.length.toLocaleString('en-GB')} effective)`,
      `marks      ${S.pages[S.page]?.marks.length ?? 0} on sheet ${S.page + 1}/${S.pages.length}`,
      `storage    ${app.store.backend}`,
      `audio      ${app.audio.ctx ? app.audio.ctx.state : 'not started'}  latency ${app.audio.latencyMs() ?? '–'} ms`,
      `voices     ${app.audio.voices} (dropped ${app.audio.dropped})`,
      `render     ${app.surface.busy ? 'rendering…' : 'idle'}  scale ${app.surface.scale.toFixed(2)} px/pt  tiles ${app.surface.tiles.size}`,
      `zoom       ${Math.round(app.camera.zoom * 100)} %`,
    ].join('\n');
  }

  async hash() {
    const app = this.app;
    const pg = app.state.pages[app.viewPage];
    this.hashOut.textContent = 'hashing…';
    const h = await PageSurface.pageHash(app.ink, pg, 1);
    this.hashOut.textContent = `sheet ${app.viewPage + 1}: ${h}`;
    return h;
  }
}
