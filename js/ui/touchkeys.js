// Typing on a phone or tablet: the on-screen keyboard.
//
// A browser only opens the keyboard when a text field is focused inside a tap, and it can close
// it again (Android's back gesture) while the field stays focused, after which focusing it does
// nothing. So every way in here (a tap on the paper, the keyboard button, the start card) blurs
// and refocuses the hidden field within the tap itself.
//
// While the keyboard is up it takes half the screen, so the desk makes room: the zoom bar, the
// tool handle and the sheets tab step aside, the typing line sits lower so more of what you've
// typed shows above it, and on a phone the type is brought up to a size you can read. All of it
// goes back when the keyboard does.

import { el } from '../util.js';
import { pitchOf } from '../model.js';
import { BASE_K } from '../render/camera.js';

const TOUCH = () => matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(hover: hover)').matches);
/** How much the visible height must drop for that to be a keyboard, not the browser's address bar. */
const KB_MIN = 120;
/** Letters this wide on screen while typing on a phone (CSS px). */
const READ_PX = 11.5;

const ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
  <rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 9.5h.01M9 9.5h.01M12 9.5h.01M15 9.5h.01M18 9.5h.01M6.5 12.5h.01M9.5 12.5h.01M12.5 12.5h.01M15.5 12.5h.01M8 15.2h8"/></svg>`;
const ICON_DOWN = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
  <rect x="2.5" y="3.5" width="19" height="11" rx="2"/><path d="M6 7h.01M9 7h.01M12 7h.01M15 7h.01M18 7h.01M8 11h8"/><path d="M9 18l3 3 3-3"/></svg>`;

const I = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const UNDO = I('<path d="M9 7 4.5 11.5 9 16"/><path d="M4.8 11.5H14a5 5 0 0 1 0 10h-2"/>');
/** The keys a phone keyboard hasn't got: the ones a typewriter has (and undo). */
const BAR = [
  { id: 'undo', label: 'Undo', icon: UNDO, run: (app) => app.shortcut('undo') },
  { gap: true },
  { id: 'left', label: 'Carriage left', icon: I('<path d="M14.5 6 8.5 12l6 6"/>'), intent: { type: 'left' }, repeat: true },
  { id: 'right', label: 'Carriage right', icon: I('<path d="M9.5 6l6 6-6 6"/>'), intent: { type: 'right' }, repeat: true },
  { id: 'up', label: 'Roll the paper back half a line', icon: I('<path d="M6 14.5l6-6 6 6"/>'), intent: { type: 'up' }, repeat: true },
  { id: 'down', label: 'Roll the paper on half a line', icon: I('<path d="M6 9.5l6 6 6-6"/>'), intent: { type: 'down' }, repeat: true },
  { id: 'tab', label: 'Tab', icon: I('<path d="M4 12h13M12.5 7.5 17 12l-4.5 4.5M20 6.5v11"/>'), intent: { type: 'tab' } },
  { gap: true },
  { id: 'correct', label: 'White out the last letter', text: 'Letter', intent: { type: 'correct' } },
  { id: 'correctWord', label: 'White out the last word', text: 'Word', intent: { type: 'correctWord' } },
];

export class TouchKeys {
  constructor(app) {
    this.app = app;
    this.touch = TOUCH();
    /** You're typing: the app may bring the keyboard back after a menu or a dialog. */
    this.want = false;
    /** The keyboard is actually taking up the screen. */
    this.up = false;
    this.baseline = 0;
    this.width = 0;
    this.btn = el('button', { id: 'kb-btn', class: 'tb', type: 'button', 'aria-label': 'Show the keyboard', 'aria-pressed': 'false' });
    this.btn.innerHTML = ICON;
    // Down on the button keeps the field focused (the keyboard doesn't flicker shut first).
    this.btn.addEventListener('pointerdown', (e) => e.preventDefault());
    this.btn.addEventListener('click', () => (this.focused() && this.up ? this.close() : this.open()));
    // With the keyboard down (using the tools, say), undo still needs a button.
    this.undoBtn = el('button', { id: 'kb-undo', class: 'tb', type: 'button', 'aria-label': 'Undo', title: 'Undo' });
    this.undoBtn.innerHTML = UNDO;
    this.undoBtn.addEventListener('click', () => app.shortcut('undo'));
    this.bar = this.buildBar();
    document.querySelector('#ui').append(this.btn, this.undoBtn, this.bar);
    document.body.classList.toggle('touch', this.touch);
    const trap = app.input.trap;
    trap.addEventListener('focus', () => {
      this.sync();
      // Inside a frame on iOS (an artifact page, an in-app browser) the keyboard can't be seen
      // from here: the frame doesn't shrink for it. If none has shown by now, the keys go up top.
      clearTimeout(this.blindT);
      this.blindT = setTimeout(() => { if (this.touch && this.focused() && !this.up) { this.blind = true; this.sync(); } }, 900);
    });
    // Losing the field closes the keyboard: the desk takes its room back straight away.
    trap.addEventListener('blur', () => {
      if (this.reopening) return;
      clearTimeout(this.blindT);
      this.blind = false;
      this.want = false;
      this.setUp(false);
    });
    const vv = window.visualViewport;
    const onVV = () => this.measure();
    (vv || window).addEventListener('resize', onVV);
    vv?.addEventListener('scroll', onVV);
    addEventListener('orientationchange', () => { this.baseline = 0; setTimeout(onVV, 400); });
    this.measure();
  }

  focused() { return document.activeElement === this.app.input.trap; }

  /** A press on b leaves the focus (and so the keyboard) where it is. */
  holdFocus(b) {
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  }

  /** If a key on the bar did take the focus after all, give it back while the finger's still on it. */
  keepUp() { if (!this.focused()) this.open(); }

  /**
   * The row above the keyboard. Its buttons never take the focus (the keyboard stays up), and
   * the carriage and platen keys repeat while held, like the real ones.
   */
  buildBar() {
    const app = this.app;
    const bar = el('div', { id: 'kb-bar', role: 'toolbar', 'aria-label': 'Typewriter keys' });
    for (const k of BAR) {
      if (k.gap) { bar.append(el('span', { class: 'kb-gap', 'aria-hidden': 'true' })); continue; }
      const b = el('button', { class: `kb-key${k.text ? ' wide' : ''}`, type: 'button', 'aria-label': k.label, title: k.label });
      b.innerHTML = (k.icon || '') + (k.text ? `<span>${k.text}</span>` : '');
      const fire = () => { app.audio.ensure(); if (k.run) k.run(app); else app.onIntent({ ...k.intent }); };
      let timer = 0;
      const stop = () => { clearTimeout(timer); clearInterval(timer); timer = 0; b.classList.remove('down'); };
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); // keep the hidden field focused: the keyboard stays up
        b.classList.add('down');
        fire();
        if (k.repeat) timer = setTimeout(() => { timer = setInterval(fire, 110); }, 420);
      });
      for (const ev of ['pointercancel', 'pointerleave']) b.addEventListener(ev, stop);
      b.addEventListener('pointerup', () => { stop(); this.keepUp(); });
      this.holdFocus(b);
      // From the keyboard or a switch: a plain click.
      b.addEventListener('click', (e) => { if (e.detail === 0) fire(); });
      bar.append(b);
    }
    const hide = el('button', { class: 'kb-key kb-hide', type: 'button', 'aria-label': 'Hide the keyboard', title: 'Hide the keyboard' });
    hide.innerHTML = ICON_DOWN;
    hide.addEventListener('pointerdown', (e) => e.preventDefault());
    hide.addEventListener('mousedown', (e) => e.preventDefault());
    hide.addEventListener('click', () => this.close());
    bar.append(hide);
    return bar;
  }

  /** From a tap: focus the hidden field so the keyboard opens, even if it was focused already. */
  open() {
    if (!this.touch) { this.app.input.focus(); return; }
    const t = this.app.input.trap;
    this.want = true;
    // Already typing with the keyboard up: nothing to do (and no flicker).
    if (this.focused() && this.up) return;
    this.reopening = true;
    if (this.focused()) t.blur();
    try { t.focus({ preventScroll: true }); } catch { t.focus(); }
    this.reopening = false;
    this.sync();
  }

  close() {
    this.want = false;
    this.app.input.trap.blur();
    this.sync();
  }

  /** How tall the screen is now, and whether that's the keyboard. */
  measure() {
    const vv = window.visualViewport;
    const h = vv ? vv.height : innerHeight, w = vv ? vv.width : innerWidth;
    // iOS pans the page under a focused field; the desk is fixed, so put it back.
    if (window.scrollY || window.scrollX) window.scrollTo(0, 0);
    // A new width (turned the phone) starts a new baseline; otherwise the tallest we've seen.
    if (Math.abs(w - this.width) > 40) { this.width = w; this.baseline = h; }
    // The layout itself can shrink with the keyboard (Android resizes the page), so remember the tallest.
    this.baseline = Math.max(this.baseline, h, this.focused() ? 0 : innerHeight);
    const kb = this.touch && this.baseline - h > KB_MIN;
    if (kb) this.blind = false;
    if (kb && !this.focused()) { this.setUp(false); return; }
    if (this.up && !kb && this.focused()) {
      // The keyboard went away but the field kept focus (Android's back gesture): let go of it,
      // so the next tap opens the keyboard again.
      this.want = false;
      this.app.input.trap.blur();
    }
    this.setUp(kb && this.focused());
    // Where the button sits: just above the keyboard.
    const bottom = vv ? Math.max(0, innerHeight - (vv.offsetTop + vv.height)) : 0;
    document.documentElement.style.setProperty('--kb-bottom', `${Math.round(bottom)}px`);
    // And how much screen is left above it (the copy holder sizes itself to that).
    document.documentElement.style.setProperty('--vis-h', `${Math.round(h)}px`);
    if (this.up) { this.app.camera.resize(); this.placeLine(); }
  }

  sync() {
    const f = this.focused() && this.touch;
    document.body.classList.toggle('touch-typing', f);
    // A keyboard we can't measure: the keys sit under the top bar instead of on top of it.
    document.body.classList.toggle('kb-blind', f && !this.up && !!this.blind);
    this.btn.setAttribute('aria-pressed', String(f && this.up));
    this.btn.setAttribute('aria-label', f && this.up ? 'Hide the keyboard' : 'Show the keyboard');
    this.btn.innerHTML = f && this.up ? ICON_DOWN : ICON;
    // Typing: an unpinned sheets panel gets out of the way.
    if (f && this.app.pagestack?.visible && !this.app.pagestack.pinned) this.app.pagestack.hide();
  }

  setUp(up) {
    if (up === this.up) { this.sync(); return; }
    this.up = up;
    document.body.classList.toggle('kb-up', up);
    const app = this.app, cam = app.camera;
    if (up) {
      // On a phone, type you can read: about READ_PX a letter (unless you've zoomed yourself).
      if (innerWidth < 700 && !cam.userZoomed) {
        this.prevZoom = cam.zoom;
        const k = READ_PX / pitchOf(app.state);
        this.typingZoom = Math.max(cam.zoom, Math.min(k / BASE_K, cam.maxZoom));
        cam.setZoom(this.typingZoom);
      }
    } else {
      // Back to how it was, if you didn't change the zoom in the meantime.
      if (this.prevZoom != null && Math.abs(cam.zoom - this.typingZoom) < 1e-3 && !cam.userZoomed) cam.setZoom(this.prevZoom);
      this.prevZoom = null;
      this.typingZoom = null;
    }
    cam.resize();
    this.placeLine();
    app.moveCamera?.({ moveMs: 160 });
    cam.apply();
    this.sync();
  }

  /** Hints and the line display sit by the typing line: with the keyboard up, that has moved. */
  placeLine() {
    const root = document.documentElement.style;
    if (this.up) root.setProperty('--sy', `${Math.round(this.app.camera.strikePoint().y)}px`);
    else root.removeProperty('--sy');
  }
}
