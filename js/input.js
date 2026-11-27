// Hidden-textarea focus trap; keydown, beforeinput and composition handling;
// pointer and wheel gestures. Turns key presses into intents for the machine.

import { decompose } from './profiles.js';

const TYPING_TARGET_OK = (t) => !t || t.id === 'trap' || t === document.body || t.closest?.('#stage');

export class Input {
  constructor(app, trap, stage) {
    this.app = app;
    this.trap = trap;
    this.stage = stage;
    this.dead = null;
    this.comp = null;
    this.pointers = new Map();
    this.drag = null;
    this.pinch = null;
    this.bind();
  }

  focus() {
    if (this.app.ui?.modalOpen) return;
    if (document.activeElement !== this.trap) {
      try { this.trap.focus({ preventScroll: true }); } catch { this.trap.focus(); }
    }
  }

  bind() {
    window.addEventListener('keydown', (e) => this.onKeyDown(e), true);
    const t = this.trap;
    t.addEventListener('compositionstart', () => { this.comp = { typed: '', dead: !!(this.dead && performance.now() - this.dead.at < 3000) }; });
    t.addEventListener('compositionupdate', (e) => this.onCompUpdate(e.data || ''));
    t.addEventListener('compositionend', (e) => this.onCompEnd(e.data || ''));
    t.addEventListener('beforeinput', (e) => this.onBeforeInput(e));
    t.addEventListener('input', () => {
      if (this.comp) return;
      // Some keyboards deliver text only through 'input' (no keydown key, no beforeinput).
      const v = t.value;
      t.value = '';
      if (v) for (const ch of v) this.intent(ch === '\n' ? { type: 'enter' } : ch === ' ' ? { type: 'space' } : { type: 'char', ch });
    });
    window.addEventListener('paste', (e) => {
      if (!TYPING_TARGET_OK(e.target)) return;
      const text = e.clipboardData && e.clipboardData.getData('text/plain');
      if (text) { e.preventDefault(); this.app.onPaste(text); }
    });
    // Pointer gestures on the stage.
    const s = this.stage;
    s.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    s.addEventListener('pointermove', (e) => this.onPointerMove(e));
    s.addEventListener('pointerup', (e) => this.onPointerUp(e));
    s.addEventListener('pointercancel', (e) => this.onPointerUp(e, true));
    s.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    window.addEventListener('mousemove', () => this.app.ui?.wake());
  }

  intent(it) { this.app.onIntent(it); }

  onKeyDown(e) {
    const app = this.app;
    const k = e.key;
    const target = e.target;
    const inUi = target && target !== this.trap && target.closest && target.closest('#ui');
    const mod = e.ctrlKey || e.metaKey;
    const altOnly = e.altKey && !e.ctrlKey && !e.metaKey;
    const altGr = e.ctrlKey && e.altKey && !e.metaKey;

    if (k === 'Escape') { e.preventDefault(); app.shortcut('escape', e); return; }
    if (app.ui?.modalOpen) return; // dialogs own the keyboard
    if (altOnly && e.shiftKey && e.code === 'KeyD') { e.preventDefault(); app.shortcut('debug'); return; }
    if (altOnly && !e.shiftKey && e.code === 'KeyP') { e.preventDefault(); app.shortcut('replay'); return; }
    if (altOnly && !e.shiftKey && e.code === 'KeyK') { e.preventDefault(); app.shortcut('keys'); return; }
    if (app.ui?.menuOpen) {
      if (!inUi || !/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) || target.type === 'range' || target.type === 'checkbox' || target.type === 'radio') {
        if ((k === 'm' || k === 'M') && !mod && !e.altKey) { e.preventDefault(); app.shortcut('mute'); }
      }
      return;
    }
    if (inUi) return;
    if (app.replay?.open) {
      if (k === ' ') { e.preventDefault(); app.replay.toggle(); }
      return;
    }
    if (e.isComposing || e.keyCode === 229) return;

    let sc = null;
    if (mod && !e.altKey && k === 'Enter') sc = ['newSheet'];
    else if (mod && e.shiftKey && k === 'Backspace') sc = ['intent', { type: 'correctWord' }];
    else if (e.shiftKey && !mod && !e.altKey && k === 'Backspace') sc = ['intent', { type: 'correct' }];
    else if (mod && !e.shiftKey && !e.altKey && (k === 'z' || k === 'Z')) sc = ['intent', { type: 'undo' }];
    else if (e.ctrlKey && !e.altKey && (k === '.' || e.code === 'Period')) sc = ['intent', { type: 'marginRelease' }];
    else if (altOnly && e.code === 'KeyR') sc = ['intent', { type: 'ribbonToggle' }];
    else if (altOnly && !e.shiftKey && e.code === 'KeyX') sc = ['trash'];
    else if (altOnly && /^Digit[0-9]$/.test(e.code)) sc = ['machineN', (Number(e.code.slice(5)) + 9) % 10];
    else if (altOnly && (e.code === 'BracketLeft' || e.code === 'BracketRight')) sc = ['machineStep', e.code === 'BracketLeft' ? -1 : 1];
    else if (altOnly && !e.shiftKey && e.code === 'KeyI') sc = ['shuttle'];
    else if (altOnly && !e.shiftKey && e.code === 'KeyL') sc = ['lcd'];
    else if (mod && !e.altKey && (k === '0' || e.code === 'Digit0')) sc = ['fit'];
    else if (mod && !e.altKey && (k === '=' || k === '+' || e.code === 'Equal' || e.code === 'NumpadAdd')) sc = ['zoomStep', 1];
    else if (mod && !e.altKey && (k === '-' || k === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract')) sc = ['zoomStep', -1];
    if (sc) {
      e.preventDefault();
      this.focus();
      if (sc[0] === 'intent') this.intent(sc[1]);
      else app.shortcut(sc[0], sc[1]);
      return;
    }
    if (mod && !altGr) return; // leave the browser's own shortcuts alone (Ctrl+C, Ctrl+V → paste event, …)

    const shift = e.shiftKey;
    let it = null;
    switch (k) {
      case 'Enter': it = { type: 'enter' }; break;
      case 'Backspace': it = { type: 'back', repeat: e.repeat }; break;
      case 'Tab': it = { type: 'tab' }; break;
      case ' ': it = { type: 'space', repeat: e.repeat }; break;
      case 'ArrowLeft': it = { type: 'left' }; break;
      case 'ArrowRight': it = { type: 'right' }; break;
      case 'ArrowUp': it = { type: 'up', full: shift }; break;
      case 'ArrowDown': it = { type: 'down', full: shift }; break;
      case 'Dead':
        this.dead = { at: performance.now(), code: e.code };
        return; // let the OS compose; the composed character arrives next
      default:
        if ([...k].length === 1) {
          const dead = this.dead && performance.now() - this.dead.at < 3000;
          this.dead = null;
          it = { type: 'char', ch: k, shift, repeat: e.repeat, dead: dead && !!decompose(k) };
        }
    }
    if (!it) return;
    e.preventDefault();
    this.focus();
    this.intent(it);
  }

  // Composition: dead keys on macOS/Linux, IMEs and Android keyboards.
  onCompUpdate(data) {
    if (!this.comp || this.comp.dead) return;
    this.diffEmit(data);
  }

  onCompEnd(data) {
    const c = this.comp;
    this.comp = null;
    if (c && c.dead) {
      this.dead = null;
      for (const ch of data) this.intent({ type: 'char', ch, dead: !!decompose(ch) });
    } else if (c) {
      this.comp = c;
      this.diffEmit(data);
      this.comp = null;
    }
    this.trap.value = '';
  }

  /** Emit what changed in the composition string since last time (Android types per character). */
  diffEmit(data) {
    const prev = this.comp.typed;
    let i = 0;
    while (i < prev.length && i < data.length && prev[i] === data[i]) i++;
    for (let j = prev.length; j > i; j--) this.intent({ type: 'back' });
    for (const ch of data.slice(i)) {
      if (ch === '\n') this.intent({ type: 'enter' });
      else if (ch === ' ') this.intent({ type: 'space' });
      else this.intent({ type: 'char', ch });
    }
    this.comp.typed = data;
  }

  onBeforeInput(e) {
    if (this.comp || e.isComposing) return;
    const t = e.inputType;
    if (t === 'insertText' && e.data) {
      e.preventDefault();
      for (const ch of e.data) this.intent(ch === ' ' ? { type: 'space' } : { type: 'char', ch });
    } else if (t === 'deleteContentBackward') {
      e.preventDefault();
      this.intent({ type: 'back' });
    } else if (t === 'insertLineBreak' || t === 'insertParagraph') {
      e.preventDefault();
      this.intent({ type: 'enter' });
    } else if (t === 'insertFromPaste') {
      // handled by the paste event
    }
  }

  // ── Pointer gestures ────────────────────────────────────────────────
  onPointerDown(e) {
    const app = this.app;
    app.audio.ensure();
    if (app.hammer.hitJam(e.clientX, e.clientY)) { e.preventDefault(); this.intent({ type: 'unjam' }); return; }
    if (e.button === 0 && !e.altKey && this.pointers.size === 0 && app.props.down(e)) return;
    if (e.altKey && e.button === 0) {
      e.preventDefault();
      app.onAltClick(e.clientX, e.clientY);
      this.focus();
      return;
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, type: e.pointerType });
    try { this.stage.setPointerCapture(e.pointerId); } catch { /* */ }
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y), z0: app.camera.zoom };
      this.drag = null;
    } else {
      this.drag = { moved: false };
    }
  }

  onPointerMove(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    const app = this.app;
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (!app.camera.isLooking()) app.camera.lookBy(0, 0);
      app.camera.userZoomed = true;
      app.camera.setZoom(this.pinch.z0 * (d / Math.max(1, this.pinch.d0)), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      return;
    }
    if (this.drag) {
      if (!this.drag.moved && Math.hypot(p.x - p.x0, p.y - p.y0) > 5) this.drag.moved = true;
      if (this.drag.moved) app.camera.lookBy(dx, dy);
    }
  }

  onPointerUp(e, cancelled) {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (!p) return;
    const wasDrag = this.drag && this.drag.moved;
    if (this.pointers.size === 0) this.drag = null;
    if (!cancelled && !wasDrag) {
      if (this.pointers.size === 0) this.app.props.tap(p.x0, p.y0);
      this.focus();
    }
  }

  onWheel(e) {
    e.preventDefault();
    const app = this.app;
    let dx = e.deltaX, dy = e.deltaY;
    if (e.deltaMode === 1) { dx *= 16; dy *= 16; } else if (e.deltaMode === 2) { dx *= innerWidth; dy *= innerHeight; }
    if (e.ctrlKey || e.metaKey) {
      if (!app.camera.isLooking()) app.camera.lookBy(0, 0);
      app.camera.userZoomed = true;
      app.camera.setZoom(app.camera.zoom * Math.exp(-dy * 0.0022), { x: e.clientX, y: e.clientY });
      return;
    }
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    app.camera.lookBy(-dx, -dy);
  }
}
