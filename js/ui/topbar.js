// The quiet bar along the top of the desk: the document's name on the left;
// the machine, sheets, sound and menu on the right. Every button opens
// exactly what it names. It fades back while you type.

import { machineById } from '../profiles.js';
import { livePages } from '../model.js';

export class TopBar {
  constructor(app) {
    this.app = app;
    const $ = (s) => document.querySelector(s);
    this.el = $('#topbar');
    this.docBtn = $('#tb-doc');
    this.docTitle = $('#tb-doc .tb-title');
    this.saveEl = $('#tb-doc .tb-save');
    this.machineBtn = $('#tb-machine');
    this.machineName = $('#tb-machine .tb-label');
    this.sheetsBtn = $('#tb-sheets');
    this.sheetCount = $('#tb-sheets .tb-count');
    this.soundBtn = $('#tb-sound');
    this.docBtn.addEventListener('click', () => app.menu?.open('documents'));
    this.machineBtn.addEventListener('click', () => app.menu?.open('machine'));
    // These two act in place, so hand the keyboard straight back to the paper (typing and Ctrl+V keep working).
    this.sheetsBtn.addEventListener('click', () => { app.pagestack.togglePinned(); this.refresh(); app.input.focus(); });
    this.soundBtn.addEventListener('click', () => { app.shortcut('mute'); app.input.focus(); });
    this.el.addEventListener('pointerenter', () => app.wakeUi());
    app.store.onStatus((s) => this.renderSave(s));
  }

  renderSave(s) {
    const t = s.state === 'saving' ? 'Saving…' : s.state === 'unavailable' ? 'Not saved' : s.state === 'error' ? 'Couldn’t save' : '';
    this.saveEl.textContent = t;
    this.saveEl.hidden = !t;
    this.saveEl.dataset.state = s.state;
    this.docBtn.title = s.state === 'unavailable'
      ? 'This browser can’t store documents here, so your work isn’t saved. Export it from the menu.'
      : 'Documents';
  }

  refresh() {
    const app = this.app;
    if (!app.state || !app.doc) return;
    this.docTitle.textContent = app.doc.title || 'Untitled';
    this.machineName.textContent = machineById(app.state.m).name;
    const n = livePages(app.state).length;
    this.sheetCount.textContent = String(n);
    app.pagestack?.updateTab(n);
    this.sheetsBtn.setAttribute('aria-label', `Sheets (${n})`);
    this.sheetsBtn.setAttribute('aria-pressed', String(!!app.pagestack.pinned));
    const muted = !!app.audio.mix.muted;
    this.soundBtn.setAttribute('aria-pressed', String(muted));
    this.soundBtn.title = muted ? 'Sound is off — click to turn it on' : 'Mute';
    this.soundBtn.classList.toggle('muted', muted);
  }
}
