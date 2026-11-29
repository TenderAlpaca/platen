// Replay: plays a document's full event log on fresh paper — strikes, returns,
// corrections, jams, sheet changes — with sound and hammers.

import { el, fmtDuration, clamp } from '../util.js';
import { derivePrefix } from '../model.js';
import { machineById, fanSlot, FAN_SIZE, propWidth } from '../profiles.js';

const SPEEDS = [
  { id: 'real', label: 'Real time', speed: 1, cap: 4000 },
  { id: '1', label: '1×', speed: 1, cap: 1200 },
  { id: '2', label: '2×', speed: 2, cap: 1200 },
  { id: '4', label: '4×', speed: 4, cap: 1200 },
  { id: '16', label: '16×', speed: 16, cap: 1200 },
];

export class Replay {
  constructor(app) {
    this.app = app;
    this.open = false;
    this.playing = false;
    this.speedId = '2';
    this.panel = document.querySelector('#replay');
    this.build();
  }

  get mode() { return SPEEDS.find((s) => s.id === this.speedId); }

  build() {
    const p = this.panel;
    this.btn = el('button', { class: 'btn icon', type: 'button', 'aria-label': 'Play', onclick: () => this.toggle() }, '▶');
    this.time = el('span', { class: 'rtime', text: '0:00 / 0:00' });
    this.speedSel = el('select', { 'aria-label': 'Playback speed', onchange: () => { const T = this.T; this.speedId = this.speedSel.value; this.buildTimeline(); this.seek(this.timeAtIndex(this.ri), true); void T; } },
      SPEEDS.map((s) => el('option', { value: s.id, selected: s.id === this.speedId }, s.label)));
    this.range = el('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': 'Replay position' });
    this.range.addEventListener('input', () => { this.scrubbing = true; this.pendingSeek = (Number(this.range.value) / 1000) * this.total; this.scheduleSeek(); });
    this.range.addEventListener('change', () => { this.scrubbing = false; });
    this.ticks = el('div', { class: 'rticks', 'aria-hidden': 'true' });
    const close = el('button', { class: 'btn icon', type: 'button', 'aria-label': 'Close replay', onclick: () => this.close() }, '✕');
    p.append(
      el('div', { class: 'rrow' }, this.btn, el('div', { class: 'rscrub' }, this.ticks, this.range), this.time, this.speedSel, close),
      this.note = el('div', { class: 'rnote', 'aria-live': 'polite' }),
    );
  }

  buildTimeline() {
    const evs = this.app.doc.events;
    const m = this.mode;
    this.tc = new Float64Array(evs.length);
    let T = 0;
    for (let i = 0; i < evs.length; i++) {
      if (i > 0) T += Math.min(Math.max(0, evs[i].t - evs[i - 1].t), m.cap) / m.speed;
      this.tc[i] = T;
    }
    this.total = Math.max(1, T + 400);
    // Sheet boundaries on the scrubber.
    this.ticks.replaceChildren(...evs.map((e, i) => (e.k === 'sheetNew' && i >= (this.app.doc.base || 3)) ? el('i', { style: { left: `${(this.tc[i] / this.total) * 100}%` } }) : null).filter(Boolean));
  }

  timeAtIndex(i) { return i <= 0 ? 0 : this.tc[Math.min(i, this.tc.length) - 1]; }

  toggleOpen() { this.open ? this.close() : this.openPanel(); }

  openPanel() {
    const app = this.app;
    if (this.open) return;
    if (app.autotype.running) app.autotype.stop();
    if (app.props.held) app.props.putDown(true);
    app.machine.reset();
    app.ensureCarriageView(true);
    this.open = true;
    this.liveDeriv = app.deriv;
    this.buildTimeline();
    this.panel.hidden = false;
    document.body.classList.add('replaying');
    app.ui.closeMenu();
    this.seek(0, true);
    this.note.textContent = 'Replaying on fresh paper. Space plays or pauses; Esc closes.';
    this.btn.focus();
  }

  close() {
    if (!this.open) return;
    const app = this.app;
    this.playing = false;
    this.open = false;
    this.panel.hidden = true;
    document.body.classList.remove('replaying');
    app.deriv = this.liveDeriv;
    app.hammer.bars = []; app.hammer.jammed = null;
    app.showPage(app.state.page, { instantCamera: true });
    app.input.focus();
  }

  toggle() {
    if (!this.open) return;
    if (this.playing) this.pause();
    else this.play();
  }

  play() {
    this.app.audio.ensure();
    if (this.ri >= this.app.doc.events.length) this.seek(0, true);
    this.playing = true;
    this.last = performance.now();
    this.btn.textContent = '❚❚';
    this.btn.setAttribute('aria-label', 'Pause');
  }

  pause() {
    this.playing = false;
    this.btn.textContent = '▶';
    this.btn.setAttribute('aria-label', 'Play');
  }

  scheduleSeek() {
    clearTimeout(this.seekTimer);
    this.seekTimer = setTimeout(() => this.seek(this.pendingSeek, true), 60);
  }

  /** Jump to time T: re-derive from the log and re-render (time-sliced). */
  seek(T, render) {
    const app = this.app;
    const evs = app.doc.events;
    let i = 0;
    while (i < evs.length && this.tc[i] <= T) i++;
    i = Math.max(i, app.doc.base || 3);
    this.ri = i;
    this.T = T;
    this.hi = i;
    this.deriv = derivePrefix(app.doc, i);
    app.deriv = this.deriv;
    app.hammer.bars = []; app.hammer.jammed = null;
    if (render) app.showPage(app.state.page, { instantCamera: true });
    this.updateUi();
  }

  updateUi() {
    if (!this.scrubbing) this.range.value = String(Math.round((this.T / this.total) * 1000));
    this.time.textContent = `${fmtDuration(this.T)} / ${fmtDuration(this.total)}`;
  }

  frame(now) {
    if (!this.open || !this.playing) return;
    const app = this.app;
    const dt = Math.min(100, now - this.last);
    this.last = now;
    this.T += dt;
    const evs = app.doc.events;
    const speed = this.mode.speed;
    // Launch hammers ahead of their impacts.
    while (this.hi < evs.length) {
      const e = evs[this.hi];
      if (e.k !== 'strike') { this.hi++; continue; }
      const prof = machineById(e.m);
      const rise = prof.mechanics.hammerRiseMs;
      const untilImpact = this.tc[this.hi] - this.T;
      if (untilImpact > rise) break;
      if (this.hi >= this.ri) {
        const lead = Math.max(0, untilImpact);
        const cpi = Math.round(app.state.pitch[e.m] || prof.pitchCpi);
        app.hammer.strike({ ch: e.ch, m: e.m, cpi, start: now - (rise - lead), rise, ret: prof.mechanics.hammerReturnMs,
          f: prof.faces ? app.state.face : 0, w: propWidth(prof, e.ch) || 0 });
        if (speed <= 4) app.audio.thock(e.m, e.seed, e.ch !== e.ch.toLowerCase() && prof.kind === 'typebar');
        if (speed < 16 || this.hi % 2 === 0) app.audio.strike(e.m, e.seed, lead, (fanSlot(e.ch) / (FAN_SIZE - 1)) * 2 - 1);
      }
      this.hi++;
    }
    let n = 0;
    while (this.ri < evs.length && this.tc[this.ri] <= this.T && n < 400) {
      this.applyOne(evs[this.ri], speed);
      this.ri++;
      n++;
    }
    if (this.ri >= evs.length && this.T >= this.total) {
      this.pause();
      this.note.textContent = 'Replay finished.';
    }
    this.updateUi();
  }

  applyOne(ev, speed) {
    const app = this.app;
    const e = { ...ev };
    const S = app.state;
    const m = S.m;
    const quiet = speed >= 16;
    switch (e.k) {
      case 'return': {
        const dur = clamp(machineById(m).mechanics.returnMs / speed, 60, 450);
        const fx = app.append(e, { returnMs: dur, replay: true });
        if (!quiet) { app.audio.carriageReturn(m, dur, 0.8); if (fx.slip) app.audio.slip(dur); }
        return;
      }
      case 'shuttle': app.append(e, { replay: true }); if (!quiet) app.audio.shuttle(m); app.hammer.dirty = true; return;
      case 'space': app.append(e, { replay: true }); if (!quiet) app.audio.space(m, 1); return;
      case 'back': app.append(e, { replay: true }); if (!quiet) app.audio.back(m, 1); return;
      case 'strike': {
        const fx = app.append(e, { replay: true });
        if (!e.d && speed <= 4) app.audio.escapement(e.m, e.seed, 4);
        if (fx.bell && !quiet) { app.audio.bell(e.m); app.ui.bellGlow(); }
        return;
      }
      case 'jam': {
        app.append(e, { replay: true });
        app.hammer.jam(null, '?', m, null);
        if (!quiet) app.audio.jam(m);
        return;
      }
      case 'unjam': app.append(e, { replay: true }); app.hammer.unjam(); return;
      case 'correct': app.append(e, { replay: true }); if (!quiet) (e.mode === 'liftoff' ? app.audio.liftoff(m, 3) : app.audio.fluid()); return;
      case 'fluid': app.append(e, { replay: true }); if (!quiet) app.audio.fluid(); return;
      case 'ctab': app.append(e, { replay: true }); if (!quiet) app.audio.lever(); return;
      // What happened to the paper, heard as it happens (a throw already makes the crumpling sound).
      case 'crumple': app.append(e, { replay: true }); return;
      case 'iron': app.append(e, { replay: true }); if (!quiet) app.audio.hiss(700); return;
      case 'punch': app.append(e, { replay: true }); if (!quiet) app.audio.punch(); return;
      case 'fold': app.append(e, { replay: true }); if (!quiet) app.audio.slip(200); return;
      case 'sheetDiscard': {
        if (!quiet) { app.audio.crumple(); if (e.page === S.page) app.audio.feed(400); }
        app.append(e, { replay: true });
        return;
      }
      case 'sheetNew': {
        if (!quiet) { app.audio.pageOut(); app.audio.feed(400); }
        app.append(e, { replay: true });
        return;
      }
      default: app.append(e, { replay: true });
    }
  }
}
