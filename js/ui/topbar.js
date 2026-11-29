// The quiet bar along the top of the desk: the document's name on the left;
// the machine, sound and menu on the right. The sheets have their own tab on the left edge and the tools
// their rail on the right. Every button opens
// exactly what it names. It fades back while you type.

import { machineById } from '../profiles.js';
import { livePages } from '../model.js';
import { keyHint } from './shortcuts.js';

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
    this.soundBtn = $('#tb-sound');
    this.filesBtn = $('#tb-files');
    this.filesBtn.title = `Your files${keyHint('open')}`;
    this.filesBtn.addEventListener('click', () => app.files.toggle('desk'));
    this.machineBtn.title = `Choose a machine${keyHint('machinePrev')}`;
    this.docBtn.addEventListener('click', () => app.menu?.open('documents'));
    this.machineBtn.addEventListener('click', () => app.menu?.open('machine'));
    // Mute acts in place, so the keyboard goes straight back to the paper (typing and Ctrl+V keep working).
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
    app.pagestack?.updateTab(n);
    const muted = !!app.audio.mix.muted;
    this.soundBtn.setAttribute('aria-pressed', String(muted));
    this.soundBtn.title = (muted ? 'Sound is off: click to turn it on' : 'Mute') + keyHint('mute');
    this.soundBtn.classList.toggle('muted', muted);
  }
}
