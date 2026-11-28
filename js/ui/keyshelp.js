// Shortcut card: opt-in, opened from the small "Shortcuts" button on the desk,
// Ctrl+/ (⌘/), or the menu. Built from the same keymap the keyboard runs on.
// Rows for one machine only show on that machine; Undo says when Realism has it off.

import { el } from '../util.js';
import { machineById } from '../profiles.js';
import { KEYMAP, SCHEME, keyHint } from './shortcuts.js';

/** One row per action that has keys to show (aliases like "next machine" ride on their pair). */
export function shortcutRows(group) { return group.filter((r) => r.keys); }

export class KeysHelp {
  constructor(app) {
    this.app = app;
    this.el = document.querySelector('#keyshelp');
    this.btn = document.querySelector('#kh-btn');
    this.rows = new Map();
    const body = el('div', { class: 'kh-body' });
    for (const [group, rows] of KEYMAP) {
      const list = el('dl', {});
      for (const r of shortcutRows(rows)) {
        const dt = el('dt', {}, r.keys.map((k) => el('kbd', { text: k })));
        const dd = el('dd', { text: r.label });
        this.rows.set(r.id, [dt, dd, r]);
        list.append(dt, dd);
      }
      body.append(el('h4', { text: group }), list);
    }
    this.el.append(
      el('header', {},
        el('span', { text: 'Keyboard shortcuts' }),
        el('button', { class: 'kh-close', type: 'button', 'aria-label': `Close shortcuts${keyHint('keys')}`, title: `Close${keyHint('keys')}`, onclick: () => this.set(false, true) }, '×')),
      el('p', { class: 'kh-scheme', text: SCHEME }),
      body);
    if (this.btn) this.btn.title = `Keyboard shortcuts${keyHint('keys')}`;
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
    for (const [dt, dd, r] of this.rows.values()) {
      if (r.when === 'undo') {
        [dt, dd].forEach((n) => n.classList.toggle('off', !undoOn));
        dd.textContent = undoOn ? r.label : `${r.label} (turned off in Realism)`;
      }
      if (r.when === 'shuttle' || r.when === 'lcd') {
        const show = r.when === 'shuttle' ? !!prof?.faces : !!prof?.mechanics.lineMemory;
        dt.hidden = dd.hidden = !show;
      }
    }
    if (!this.el.hidden) document.documentElement.style.setProperty('--kh-h', `${this.el.offsetHeight}px`);
  }
}
