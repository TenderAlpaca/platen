// Page stack: a slim strip on the left edge with thumbnails of all sheets.
// Opened with the Sheets button in the top bar (stays open until closed),
// or for a moment by hovering the left edge.

import { el } from '../util.js';
import { PageSurface } from '../render/page.js';
import { HALF_PT, livePages } from '../model.js';

export class PageStack {
  constructor(app) {
    this.app = app;
    this.el = document.querySelector('#pagestack');
    this.hot = document.querySelector('#stack-hot');
    this.list = el('div', { class: 'stack-list', role: 'list' });
    this.closeBtn = el('button', { class: 'stack-close', type: 'button', 'aria-label': 'Close sheets', title: 'Close', hidden: true, onclick: () => this.togglePinned(false) }, '×');
    this.el.append(el('div', { class: 'stack-title' }, el('span', { text: 'Sheets' }), this.closeBtn), this.list);
    this.cache = new Map();
    this.visible = false;
    this.pinned = false;
    this.hot.addEventListener('mouseenter', () => this.show(true));
    this.el.addEventListener('mouseleave', () => { if (!this.pinned) this.hide(); });
    this.browse = document.querySelector('#browse');
    this.buildBrowse();
  }

  show(hover) {
    if (this.app.replay?.open) return;
    this.visible = true;
    this.el.classList.add('show');
    this.el.setAttribute('aria-hidden', 'false');
    this.update();
    if (hover) this.el.dataset.hover = '1';
  }

  /** The Sheets button: keep the strip open until it's pressed again or closed. */
  togglePinned(on = !this.pinned) {
    this.pinned = on;
    this.closeBtn.hidden = !on;
    if (on) this.show(); else this.hide();
    this.app.topbar?.refresh();
  }

  hide() {
    this.visible = false;
    this.el.classList.remove('show');
    this.el.setAttribute('aria-hidden', 'true');
    delete this.el.dataset.hover;
  }

  async update() {
    if (!this.visible) return;
    const app = this.app;
    const S = app.replay?.open ? app.replay.liveDeriv.state : app.state;
    const live = livePages(S);
    const items = live.map(({ pg, i, n }) => ({ pg, i, n, carbon: false }));
    if (app.doc.settings.carbon) live.forEach(({ pg, i, n }) => items.push({ pg, i, n, carbon: true }));
    const canTrash = !app.replay?.open;
    const nodes = items.map(({ pg, i, n, carbon }) => {
      const key = `${i}|${carbon ? 1 : 0}`;
      let entry = this.cache.get(key);
      if (!entry) {
        const canvas = el('canvas', { class: 'thumb', width: '1', height: '1', 'aria-hidden': 'true' });
        entry = { canvas, sig: '' };
        this.cache.set(key, entry);
      }
      const current = i === S.page && !carbon;
      const viewing = i === app.viewPage && carbon === app.viewCarbon;
      const btn = el('button', {
        class: 'sheetbtn' + (current ? ' current' : '') + (viewing ? ' viewing' : ''), type: 'button',
        'aria-label': `${carbon ? 'Carbon copy of sheet' : 'Sheet'} ${n}${current ? ' (in the machine)' : ''}`,
        onclick: () => app.browseSheet(i, carbon),
      }, entry.canvas, el('span', { text: carbon ? `Carbon ${n}` : `Sheet ${n}` }));
      const x = !carbon && canTrash ? el('button', {
        class: 'sheetx', type: 'button', title: 'Trash this sheet',
        'aria-label': `Trash sheet ${n}${current ? ' (in the machine — a fresh sheet is fed in)' : ''}`,
        onclick: (e) => { e.stopPropagation(); app.trashSheet(i); },
      }, '×') : null;
      const item = el('div', { class: 'sheetitem', role: 'listitem' }, btn, x);
      const sig = `${pg.marks.length}|${pg.paper}|${app.ink.generation}|${app.doc.settings.carbonColor}`;
      if (entry.sig !== sig) {
        entry.sig = sig;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const scale = (64 / pg.w) * dpr;
        PageSurface.renderFull(app.ink, pg, scale, { carbon, carbonColor: app.doc.settings.carbonColor }).then((c) => {
          entry.canvas.width = c.width; entry.canvas.height = c.height;
          entry.canvas.style.width = `${c.width / dpr}px`;
          entry.canvas.style.height = `${c.height / dpr}px`;
          entry.canvas.getContext('2d').drawImage(c, 0, 0);
        });
      }
      return item;
    });
    this.list.replaceChildren(...nodes);
  }

  buildBrowse() {
    const app = this.app;
    this.browseLabel = el('span', { class: 'blabel' });
    this.lineInput = el('input', { type: 'number', min: '1', max: '99', step: '1', 'aria-label': 'Line to reinsert at', class: 'lineinput' });
    this.reinsertBtn = el('button', { class: 'btn small primary', type: 'button', onclick: () => this.reinsert() }, 'Reinsert this sheet');
    this.browse.append(this.browseLabel,
      el('label', { class: 'bline' }, el('span', { text: 'at line' }), this.lineInput),
      this.reinsertBtn,
      el('button', { class: 'btn small', type: 'button', onclick: () => { app.ensureCarriageView(); app.input.focus(); } }, 'Back to carriage'));
  }

  updateBrowse() {
    const app = this.app;
    const S = app.state;
    const browsing = !app.replay?.open && (app.viewPage !== S.page || app.viewCarbon);
    this.browse.hidden = !browsing;
    if (!browsing) return;
    const pg = S.pages[app.viewPage];
    const live = livePages(S);
    const n = live.find((p) => p.i === app.viewPage)?.n ?? app.viewPage + 1;
    this.browseLabel.textContent = app.viewCarbon ? `Carbon copy of sheet ${n}` : `Sheet ${n} of ${live.length}`;
    const canReinsert = !app.viewCarbon;
    this.reinsertBtn.hidden = !canReinsert;
    this.lineInput.parentElement.hidden = !canReinsert;
    if (canReinsert && document.activeElement !== this.lineInput) {
      // Default: the line nearest the middle of the screen.
      const mid = app.camera.screenToPage(innerWidth / 2, innerHeight / 2);
      const half = Math.max(0, Math.round((mid.y - pg.y0) / HALF_PT / 2) * 2);
      this.lineInput.value = String(Math.min(99, half / 2 + 1));
    }
  }

  reinsert() {
    const app = this.app;
    const line = Math.max(1, Math.min(99, Number(this.lineInput.value) || 1));
    app.reinsertSheet(app.viewPage, (line - 1) * 2);
  }
}
