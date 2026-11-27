// In-page dialogs (alert/confirm/prompt are blocked in artifacts) and toasts.

import { el } from '../util.js';

export class Dialogs {
  constructor(app, root) {
    this.app = app;
    this.root = root;
    this.stack = [];
  }

  get open() { return this.stack.length > 0; }

  /**
   * Show a modal. `body` is a Node; buttons: [{label, value, primary, danger}].
   * Resolves with the clicked button's value (or null on Esc/backdrop).
   */
  modal({ title, body, buttons = [{ label: 'Close', value: null }], wide = false, onOpen }) {
    return new Promise((resolve) => {
      const prevFocus = document.activeElement;
      const titleId = 'dlg-' + Math.random().toString(36).slice(2, 8);
      const close = (v) => {
        wrap.remove();
        this.stack = this.stack.filter((d) => d !== entry);
        if (prevFocus && prevFocus.focus) try { prevFocus.focus({ preventScroll: true }); } catch { /* */ }
        if (!this.open) this.app.input?.focus();
        resolve(v);
      };
      const btns = buttons.map((b) => el('button', {
        class: 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : ''), type: 'button',
        onclick: () => close(typeof b.value === 'function' ? b.value() : b.value),
      }, b.label));
      const box = el('div', { class: 'dialog' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
        el('h2', { id: titleId, text: title }), body, el('div', { class: 'dialog-actions' }, btns));
      const wrap = el('div', { class: 'dialog-wrap', onclick: (e) => { if (e.target === wrap) close(null); } }, box);
      const entry = { close, box };
      this.stack.push(entry);
      this.root.append(wrap);
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
        if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type === 'text') {
          const primary = buttons.find((b) => b.primary);
          if (primary) { e.preventDefault(); close(typeof primary.value === 'function' ? primary.value() : primary.value); }
        }
        if (e.key === 'Tab') {
          const f = [...box.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((n) => !n.disabled);
          if (!f.length) return;
          if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
          else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
        }
      });
      requestAnimationFrame(() => {
        const first = box.querySelector('input, textarea, select') || box.querySelector('.btn.primary') || box.querySelector('button');
        first?.focus();
        onOpen?.(box);
      });
    });
  }

  closeTop() { const top = this.stack[this.stack.length - 1]; if (top) top.close(null); }

  confirm(title, text, okLabel = 'OK', danger = false) {
    return this.modal({ title, body: el('p', { text }), buttons: [{ label: 'Cancel', value: false }, { label: okLabel, value: true, primary: !danger, danger }] });
  }

  async prompt(title, label, value = '') {
    const input = el('input', { type: 'text', value, 'aria-label': label, maxlength: '120' });
    const body = el('label', { class: 'field' }, el('span', { text: label }), input);
    const v = await this.modal({ title, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Save', value: () => input.value, primary: true }], onOpen: () => input.select() });
    return v == null ? null : String(v).trim();
  }
}

export class Toasts {
  constructor(root) { this.root = root; }
  show(text, { action, onAction, ms = 4000 } = {}) {
    const t = el('div', { class: 'toast', role: 'status' }, el('span', { text }));
    let done = false;
    const close = () => { if (done) return; done = true; t.classList.add('out'); setTimeout(() => t.remove(), 250); };
    if (action) t.append(el('button', { class: 'btn small', type: 'button', onclick: () => { onAction?.(); close(); } }, action));
    this.root.append(t);
    const timer = setTimeout(close, ms);
    return { close: () => { clearTimeout(timer); close(); } };
  }
}
