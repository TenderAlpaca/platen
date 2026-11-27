// Shortcut card: opt-in, opened from the small "Shortcuts" button on the
// desk, Alt+K, or the menu. Rows for one machine only show on that machine.

import { el } from '../util.js';
import { machineById } from '../profiles.js';
import { SHORTCUT_GROUPS, ALT } from './shortcuts.js';

export class KeysHelp {
  constructor(app) {
    this.app = app;
    this.el = document.querySelector('#keyshelp');
    this.btn = document.querySelector('#kh-btn');
    this.rows = new Map();
    const body = el('div', { class: 'kh-body' });
    for (const [group, rows] of SHORTCUT_GROUPS) {
      const list = el('dl', {});
      for (const [keys, label, id] of rows) {
        const dt = el('dt', {}, keys.map((k) => el('kbd', { text: k })));
        const dd = el('dd', { text: label });
        if (id) this.rows.set(id, [dt, dd]);
        list.append(dt, dd);
      }
      body.append(el('h4', { text: group }), list);
    }
    this.el.append(
      el('header', {},
        el('span', { text: 'Keyboard shortcuts' }),
        el('button', { class: 'kh-close', type: 'button', 'aria-label': `Close shortcuts (${ALT}+K)`, title: `Close (${ALT}+K)`, onclick: () => this.set(false, true) }, '×')),
      body);
    this.btn?.addEventListener('click', () => this.set(true, true));
  }

  get visible() { return !this.el.hidden; }

  /** Closed by default; reopens if you left it open last time. */
  init() {
    this.set(!!this.app.prefs.keysHelp, false);
  }

  set(show, fromUser) {
    this.el.hidden = !show;
    if (this.btn) this.btn.hidden = show;
    document.body.classList.toggle('keys-on', show);
    this.refresh();
    if (fromUser) {
      this.app.prefs.keysHelp = show;
      this.app.savePrefs();
      this.app.menu?.refresh();
      this.app.input.focus();
    }
  }

  toggle() { this.set(!this.visible, true); }

  refresh() {
    const prof = this.app.state ? machineById(this.app.state.m) : null;
    const undoOn = !!this.app.toggles?.undo;
    const undo = this.rows.get('undo');
    undo.forEach((n) => n.classList.toggle('off', !undoOn));
    undo[1].textContent = undoOn ? 'Undo' : 'Undo (turned off in Realism)';
    this.rows.get('shuttle').forEach((n) => { n.hidden = !prof?.faces; });
    this.rows.get('lcd').forEach((n) => { n.hidden = !prof?.mechanics.lineMemory; });
    if (!this.el.hidden) document.documentElement.style.setProperty('--kh-h', `${this.el.offsetHeight}px`);
  }
}
