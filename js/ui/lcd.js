// The one-line display of an electronic typewriter with line memory
// (Nakajima WPT-150). Keystrokes collect here, can be corrected for free,
// and print as a burst when Return is pressed. Nothing here is recorded in
// the event log until it prints, like the real machine's buffer.

import { machineById } from '../profiles.js';
import { colOf, leftCol, rightCol, pageCols } from '../model.js';

const VISIBLE = 26;
// Intents that move the carriage or change the machine print the buffer first.
// (A new sheet doesn't: the line stays in memory and prints on the next Return.)
const FLUSHERS = new Set(['tab', 'left', 'right', 'up', 'down', 'moveTo', 'correctWord', 'marginRelease',
  'machine', 'ribbonToggle', 'ribbonNew', 'config', 'shuttle']);

export class Lcd {
  constructor(app) {
    this.app = app;
    this.el = document.querySelector('#lcd');
    this.textEl = this.el.querySelector('.lcd-text');
    this.modeEl = this.el.querySelector('.lcd-mode');
    this.colEl = this.el.querySelector('.lcd-col');
    this.buf = [];
    this.on = true;
    this.printing = 0;
  }

  get prof() { return machineById(this.app.state.m); }
  /** The current machine has a display at all. */
  get present() { return !!this.prof.mechanics.lineMemory; }
  /** Line memory is collecting keystrokes. */
  get enabled() { return this.present && this.on && !this.app.replay?.open; }

  clear() { this.buf = []; this.render(); }

  /** Room left on the line for buffered characters. */
  room() {
    const S = this.app.state;
    const end = S.mr ? pageCols(S) : rightCol(S);
    return end - colOf(S) - this.buf.length;
  }

  /** Handle an intent if line memory owns it. Returns true when consumed. */
  route(it) {
    if (!this.enabled) return false;
    const app = this.app;
    const m = app.machine;
    switch (it.type) {
      case 'char': {
        if (!m.charOk(it)) return true;
        if (this.room() <= 0) { this.full(); return true; }
        this.buf.push({ type: 'char', ch: it.ch, dead: !!it.dead });
        app.audio.keyClick(this.prof.id);
        this.render();
        return true;
      }
      case 'space': {
        if (this.room() <= 0) { this.full(); return true; }
        this.buf.push({ type: 'space' });
        app.audio.keyClick(this.prof.id);
        this.render();
        return true;
      }
      case 'back': case 'correct': case 'undo': {
        if (!this.buf.length) return false;
        this.buf.pop();
        app.audio.keyClick(this.prof.id, true);
        this.render();
        return true;
      }
      case 'enter':
        this.flush();
        return false;
      default:
        if (FLUSHERS.has(it.type)) this.flush();
        return false;
    }
  }

  full() {
    this.app.machine.nope();
    this.app.ui.hint('Line memory full — press Return to print the line', 'lcdfull', 2200);
  }

  /** Print everything in the buffer, at the machine's print speed. */
  flush() {
    if (!this.buf.length) return;
    const items = this.buf;
    this.buf = [];
    this.printing = items.length;
    for (const b of items) this.app.machine.intent({ ...b, fromMem: true, burst: true });
    this.render();
    clearTimeout(this.printTimer);
    this.printTimer = setTimeout(() => { this.printing = 0; this.render(); }, items.length * (this.prof.mechanics.printMs || 80) + 200);
  }

  /** Alt+Shift+L: line memory on/off (direct printing). */
  toggle() {
    if (!this.present) {
      this.app.machine.nope();
      this.app.ui.hint('Only the Nakajima has a line-memory display', 'lcd', 1800);
      return;
    }
    if (this.on) this.flush();
    this.on = !this.on;
    this.app.audio.keyClick(this.prof.id);
    this.app.ui.hint(this.on ? 'Line memory: type, fix, then Return prints the line' : 'Direct: every key prints at once', 'lcd', 2400);
    this.render();
    this.app.menu?.refresh();
  }

  render() {
    const show = this.present && !this.app.replay?.open;
    this.el.hidden = !show;
    document.body.classList.toggle('lcd-on', show);
    if (!show) return;
    const text = this.buf.map((b) => (b.type === 'space' ? ' ' : b.ch)).join('');
    const vis = text.length > VISIBLE - 1 ? text.slice(text.length - (VISIBLE - 1)) : text;
    this.textEl.textContent = this.on ? (this.printing && !text ? 'PRINTING' : vis) : 'DIRECT';
    this.el.classList.toggle('direct', !this.on);
    this.el.classList.toggle('busy', !!this.printing && !text);
    this.modeEl.textContent = this.on ? 'LINE' : 'DIR';
    // Sit just below the daisywheel, whatever the zoom.
    const cam = this.app.camera;
    if (cam) {
      const sy = cam.strikePoint().y;
      const top = Math.round(Math.min(sy + (72 * cam.k) / 1.5 + 12, innerHeight - 64));
      if (top !== this.top) { this.top = top; document.documentElement.style.setProperty('--lcd-top', `${top}px`); }
    }
    const S = this.app.state;
    this.colEl.textContent = S && S.page >= 0 ? `C${String(Math.max(0, colOf(S) - leftCol(S)) + this.buf.length + 1).padStart(3, '0')}` : '';
  }
}
