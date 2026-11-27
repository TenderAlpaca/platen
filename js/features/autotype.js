// Auto-type: types text on the current machine with humanized timing,
// carriage returns at word boundaries and automatic sheet feeds.

import { mulberry32, gaussian, sleep, randomSeed, el } from '../util.js';
import { typewriterize, substituteFor, machineById } from '../profiles.js';
import { rightCol, leftCol, baselineY, bottomLimit, colOf } from '../model.js';

export class AutoType {
  constructor(app) {
    this.app = app;
    this.running = false;
    this.token = 0;
    this.status = document.querySelector('#autotype-status');
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.token++;
    this.status.hidden = true;
    this.app.ui.hint('Auto-type stopped', 'autotype', 1800);
  }

  /** Split text into a plan of tokens: words, spaces, newlines, tabs. */
  tokenize(text) {
    const out = [];
    const re = /(\n)|(\t)|( +)|([^\s]+)/g;
    let m;
    while ((m = re.exec(text))) {
      if (m[1]) out.push({ t: 'nl' });
      else if (m[2]) out.push({ t: 'tab' });
      else if (m[3]) out.push({ t: 'sp', n: m[3].length });
      else out.push({ t: 'word', s: m[4] });
    }
    return out;
  }

  /** Expand a word into char intents, applying strict-mode workarounds. */
  expand(word) {
    const app = this.app;
    const prof = machineById(app.state.m);
    const strict = app.toggles.strict;
    const its = [];
    for (const ch of word) {
      const seq = strict ? substituteFor(prof, ch) : [ch];
      for (const c of seq) its.push(c === '\b' ? { type: 'back' } : { type: 'char', ch: c });
    }
    return its;
  }

  width(its) { return its.reduce((n, it) => n + (it.type === 'char' ? 1 : it.type === 'back' ? -1 : 0), 0); }

  /** Next intents to perform given the current machine state. */
  *plan(tokens) {
    const app = this.app;
    let atLineStart = true;
    for (let i = 0; i < tokens.length; i++) {
      const tk = tokens[i];
      const S = app.state;
      if (baselineY(S) > bottomLimit(S) + 0.01) { yield [{ type: 'newSheet' }]; atLineStart = true; }
      if (tk.t === 'nl') { yield [{ type: 'enter' }]; atLineStart = true; continue; }
      if (tk.t === 'tab') { yield [{ type: 'tab' }]; continue; }
      if (tk.t === 'sp') {
        if (atLineStart) continue;
        const col = app.machine.projectedCol();
        if (col + tk.n >= rightCol(app.state) - 1) { yield [{ type: 'enter' }]; atLineStart = true; continue; }
        yield Array.from({ length: tk.n }, () => ({ type: 'space' }));
        continue;
      }
      let its = this.expand(tk.s);
      if (!its.length) continue;
      const S2 = app.state;
      const lc = leftCol(S2), rc = rightCol(S2);
      const col = app.machine.projectedCol();
      const w = this.width(its);
      if (col + w > rc && col > lc) {
        yield [{ type: 'enter' }];
        atLineStart = true;
        if (baselineY(app.state) > bottomLimit(app.state) + 0.01) yield [{ type: 'newSheet' }];
      }
      // A word longer than a line: hyphenate.
      while (this.width(its) > rc - lc) {
        const room = rc - lc - 1;
        yield [...its.slice(0, room), { type: 'char', ch: '-' }];
        its = its.slice(room);
        yield [{ type: 'enter' }];
        if (baselineY(app.state) > bottomLimit(app.state) + 0.01) yield [{ type: 'newSheet' }];
      }
      yield its;
      atLineStart = false;
    }
  }

  async start(text, { wpm = 70, instant = false } = {}) {
    const app = this.app;
    this.stop();
    text = typewriterize(String(text)).replace(/\f/g, '\n');
    if (!text.trim()) return;
    app.ensureCarriageView();
    app.audio.ensure();
    const tokens = this.tokenize(text);
    const token = ++this.token;
    this.running = true;
    if (instant) {
      app.batchBegin();
      try {
        for (const batch of this.plan(tokens)) {
          for (const it of batch) this.app.machine.intent({ ...it, auto: true, silent: true, instant: true, seed: randomSeed() });
        }
      } finally {
        app.batchEnd();
        this.running = false;
      }
      app.ui.hint(`Typed ${text.length.toLocaleString('en-GB')} characters`, 'autotype', 2200);
      return;
    }
    const total = text.length;
    let done = 0;
    this.status.hidden = false;
    const rng = mulberry32(randomSeed());
    const base = 60000 / (Math.max(20, Math.min(200, wpm)) * 5);
    let prev = ' ';
    for (const batch of this.plan(tokens)) {
      for (const it of batch) {
        if (token !== this.token) return;
        // Wait for the carriage (returns, feeds) before deciding the next move.
        while (token === this.token && (this.app.machine.queue.length || performance.now() < this.app.machine.busyUntil)) await sleep(12);
        if (token !== this.token) return;
        this.app.machine.intent({ ...it, auto: true });
        if (it.type === 'char' || it.type === 'space') done++;
        this.status.textContent = `Auto-typing ${Math.min(100, Math.round((done / total) * 100))} % — Esc to stop`;
        let d = base * (1 + gaussian(rng) * 0.22);
        const ch = it.type === 'char' ? it.ch : it.type === 'space' ? ' ' : '\n';
        if (/[.,;:!?]/.test(prev)) d *= 2.5 + rng() * 1.5;
        if (ch !== ch.toLowerCase() && ch === ch.toUpperCase()) d *= 1.5;
        if (ch === ' ') d *= 0.85;
        if (rng() < 0.04) d *= 2.2;
        prev = ch;
        await sleep(Math.max(28, d));
      }
    }
    if (token === this.token) { this.running = false; this.status.hidden = true; }
  }

  /** The "Type out text…" dialog. */
  async dialog(prefill = '') {
    const app = this.app;
    const ta = el('textarea', { rows: '8', placeholder: 'Paste text here, or choose a .txt file below', 'aria-label': 'Text to type' });
    ta.value = prefill;
    const file = el('input', { type: 'file', accept: '.txt,text/plain', 'aria-label': 'Text file' });
    file.addEventListener('change', async () => { const f = file.files[0]; if (f) ta.value = await f.text(); });
    const drop = el('div', { class: 'dropzone' }, 'Drop a .txt file here, or ', el('label', { class: 'linkish' }, 'choose a file', file));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', async (e) => {
      e.preventDefault(); e.stopPropagation(); drop.classList.remove('over');
      const f = e.dataTransfer.files[0]; if (f) ta.value = await f.text();
    });
    const wpmOut = el('output', { text: `${app.prefs.autoWpm} WPM` });
    const wpm = el('input', { type: 'range', min: '20', max: '200', step: '5', value: String(app.prefs.autoWpm), 'aria-label': 'Speed in words per minute' });
    wpm.addEventListener('input', () => { wpmOut.textContent = `${wpm.value} WPM`; });
    const inst = el('input', { type: 'checkbox', 'aria-label': 'Instant' });
    const body = el('div', { class: 'stack-form' },
      ta, drop,
      el('div', { class: 'row' }, el('label', { class: 'field grow' }, el('span', { text: 'Speed' }), wpm), wpmOut),
      el('label', { class: 'check' }, inst, el('span', { text: 'Instant (no animation or sound)' })),
      el('p', { class: 'muted', text: 'Types on the current machine from the carriage position, wrapping at word boundaries and feeding new sheets. Esc stops.' }));
    const go = await app.dialogs.modal({ title: 'Type out text', body, wide: true, buttons: [{ label: 'Cancel', value: false }, { label: 'Start typing', value: true, primary: true }] });
    if (!go) return;
    app.prefs.autoWpm = Number(wpm.value);
    app.savePrefs();
    app.ui.closeMenu();
    this.start(ta.value, { wpm: Number(wpm.value), instant: inst.checked });
  }
}

void colOf;
