// The carriage/platen state machine: turns intents into events, with real
// timing — hammer flight, jams, the bell, margin lock, and queueing while the
// carriage returns.

import { randomSeed, clamp } from './util.js';
import { machineById, machineCharset, decompose, fanSlot, FAN_SIZE, capsOf, propWidth } from './profiles.js';
import {
  pitchOf, colOf, rightCol, leftX, leftCol, pageCols, bellCol, baselineY, bottomLimit, hardStopY, lineStep,
  minHalf, maxHalf, ribbonChoices,
} from './model.js';

const DEFERRED_GAP = 48; // ms between queued strikes replayed after a return
const TYPING = new Set(['char', 'space', 'back', 'enter', 'tab', 'left', 'right', 'up', 'down', 'correct', 'correctWord', 'moveTo', 'marginRelease']);

export class Machine {
  constructor(app) {
    this.app = app;
    this.queue = [];
    this.inflight = [];
    this.busyUntil = 0;
    this.lastStart = 0;
    this.lastKeyT = 0;
    this.timer = 0;
    this.impactTimer = 0;
    this.hinted = new Set();
  }

  get S() { return this.app.state; }
  prof() { return machineById(this.S.m); }
  T() { return this.app.toggles; }
  strict() { return this.T().strict; }
  jamsOn() { return this.T().jams && this.prof().mechanics.jamWindowMs != null; }
  jamWindow() { return this.T().jamWindowMs ?? this.prof().mechanics.jamWindowMs; }
  instantInk() { return this.T().instantInk; }

  /** Refusal sound: electronics beep, mechanical machines thunk. */
  nope() { const p = this.prof(); if (p.sound.bell.beep) this.app.audio.beep(p.id); else this.app.audio.blocked(); }

  /** Strict charset check for a typed character (shared with the line-memory display). */
  charOk(it) {
    const prof = this.prof();
    if (it.auto || !this.strict() || machineCharset(prof).has(it.ch)) return true;
    this.nope();
    const hint = prof.charset.hints[it.ch] || `No ${it.ch} key on the ${prof.name}`;
    if (!this.hinted.has(prof.id + it.ch)) { this.hinted.add(prof.id + it.ch); this.app.ui.hint(hint, 'charset'); }
    return false;
  }

  isBusy() { return this.queue.length > 0 || performance.now() < this.busyUntil; }
  isIdle() { return !this.isBusy() && this.inflight.length === 0; }

  /** Columns the carriage will have advanced once in-flight strikes land. */
  projectedCol() { return colOf(this.S) + this.inflight.filter((f) => !f.noAdvance).length; }

  busyFor(ms) { this.busyUntil = Math.max(this.busyUntil, performance.now() + ms); }

  reset() {
    for (const f of this.inflight) f.cancelSound?.();
    this.queue = []; this.inflight = []; this.busyUntil = 0;
    clearTimeout(this.timer); clearTimeout(this.impactTimer);
  }

  intent(it) {
    const app = this.app;
    const now = performance.now();
    it.t = now;
    if (!it.silent) { app.audio.ensure(); app.audio.activity(); }
    if (it.type === 'unjam') { this.unjam(); return; }
    if (this.S.jammed) {
      if (TYPING.has(it.type)) { app.audio.blocked(); app.ui.hint('Jammed — press Esc or click the bars to free them', 'jam'); }
      return;
    }
    if (it.type === 'char') it.ch = capsOf(this.prof(), it.ch);
    // Line memory: typing goes to the display first; Return prints the line.
    if (app.lcd && !it.auto && !it.fromMem && !it.silent && app.lcd.route(it)) return;
    if (it.repeat) {
      const kr = this.prof().mechanics.keyRepeat;
      const key = it.type === 'char' ? it.ch : it.type === 'space' ? ' ' : it.type === 'back' ? 'Backspace' : null;
      if (!kr || !key || !kr.includes(key)) return;
    }
    if (TYPING.has(it.type) && !it.auto) app.ensureCarriageView();

    if (it.type === 'char') {
      const prof = this.prof();
      if (!it.fromMem && !this.charOk(it)) return;
      // Pressure from the time since the previous keystroke (mechanical machines only).
      const dt = now - this.lastKeyT;
      this.lastKeyT = now;
      it.p = prof.ink.pressureSensitivity > 0 ? clamp(1.08 - (dt - 80) / 700, 0.55, 1) : 1;
      if (it.pressure != null) it.p = it.pressure;
      // Jam: a second key while the previous bar is still within its jam window.
      if (!it.auto && this.jamsOn() && now >= this.busyUntil && this.queue.length === 0) {
        const last = this.inflight[this.inflight.length - 1];
        if (last && !last.noAdvance && now - last.start < this.jamWindow()) { this.doJam(last, it); return; }
      }
      // Dead-key composition: the accent strikes without escapement, then the letter.
      if (it.dead) {
        const d = decompose(it.ch);
        if (d) {
          const deferred = now < this.busyUntil || this.queue.length > 0;
          for (const acc of d.accents) this.queue.push({ ...it, type: 'char', ch: acc, noAdvance: true, dead: false, deferred });
          this.queue.push({ ...it, type: 'char', ch: d.base, dead: false, deferred: true });
          this.pump();
          return;
        }
      }
    }
    it.deferred = now < this.busyUntil || this.queue.length > 0;
    this.queue.push(it);
    this.pump();
  }

  pump() {
    clearTimeout(this.timer);
    while (this.queue.length) {
      const now = performance.now();
      if (now < this.busyUntil) { this.timer = setTimeout(() => this.pump(), this.busyUntil - now + 1); return; }
      const it = this.queue[0];
      if (it.type !== 'char' && this.inflight.length) return; // impacts re-pump
      // Burst printing from line memory runs at the machine's print speed.
      const gap = it.burst ? (this.prof().mechanics.printMs || 80) : it.type === 'char' && it.deferred && !it.silent ? DEFERRED_GAP : 0;
      if (gap && now - this.lastStart < gap) {
        this.timer = setTimeout(() => this.pump(), gap - (now - this.lastStart) + 1);
        return;
      }
      this.queue.shift();
      this.start(it, now);
    }
  }

  /** Called every frame: land strikes whose hammer has reached the paper. */
  tick(now) {
    let landed = false;
    while (this.inflight.length && this.inflight[0].impactAt <= now) {
      this.impact(this.inflight.shift());
      landed = true;
    }
    if (landed && this.queue.length) this.pump();
    if (this.inflight.length) {
      clearTimeout(this.impactTimer);
      // Backup when frames are throttled (hidden tab).
      this.impactTimer = setTimeout(() => this.tick(performance.now()), Math.max(0, this.inflight[0].impactAt - now) + 30);
    }
  }

  start(it, now) {
    const app = this.app;
    const S = this.S;
    const prof = this.prof();
    const m = S.m;
    const T = this.T();
    switch (it.type) {
      case 'char': {
        const col = this.projectedCol();
        if (!S.mr && !it.noAdvance && col >= rightCol(S)) {
          if (!(T.marginLock === 'soft' && col < pageCols(S))) { this.nope(); app.ui.flashMargin(); return; }
        }
        if (!S.mr && baselineY(S) > bottomLimit(S) + 0.01) { this.nope(); app.showPageEnd(); return; }
        const rise = it.silent || this.instantInk() || it.instant ? 0 : prof.mechanics.hammerRiseMs;
        const seed = it.seed ?? randomSeed();
        const cpi = Math.round(72 / pitchOf(S));
        const cap = it.ch !== it.ch.toLowerCase();
        const f = { ch: it.ch, m, cpi, seed, p: it.p ?? 1, start: now, impactAt: now + rise, noAdvance: !!it.noAdvance, ribbon: S.ribbon, it };
        if (!it.silent) {
          app.audio.thock(m, seed, cap && prof.kind === 'typebar');
          app.machineView?.press(it.ch);
          const slotNorm = (fanSlot(it.ch) / (FAN_SIZE - 1)) * 2 - 1;
          f.cancelSound = app.audio.strike(m, seed, rise, slotNorm);
          f.h = app.hammer.strike({ ch: it.ch, m, cpi, start: now, rise: Math.max(rise, 0), ret: prof.mechanics.hammerReturnMs,
            f: prof.faces ? S.face : 0, w: propWidth(prof, it.ch) || 0 });
        }
        this.inflight.push(f);
        this.lastStart = now;
        // Electronics print at a fixed rate; faster typing queues in the keyboard buffer.
        if (prof.mechanics.minGapMs && !it.silent && !it.burst) this.busyFor(prof.mechanics.minGapMs);
        if (rise === 0) this.tick(now);
        else this.tick(now);
        return;
      }
      case 'space': {
        const col = colOf(S);
        if (!S.mr && T.marginLock === 'soft' && col >= bellCol(S)) { this.start({ ...it, type: 'enter' }, now); return; }
        if (!S.mr && col >= rightCol(S) && T.marginLock !== 'soft') { this.nope(); app.ui.flashMargin(); return; }
        const fx = app.append({ t: app.docT(), k: 'space' });
        if (it.burst) this.lastStart = now;
        if (!it.silent) { app.audio.space(m, randomSeed()); app.machineView?.press(' '); }
        if (fx.bell && !it.silent) this.bell();
        return;
      }
      case 'back': {
        const lx = leftX(S);
        if (!S.mr && S.x <= lx + 0.01) { if (!it.silent) this.nope(); return; }
        if (S.x <= 0.01) { if (!it.silent) this.nope(); return; }
        app.append({ t: app.docT(), k: 'back' });
        if (!it.silent) { app.audio.back(m, randomSeed()); app.machineView?.press('\b'); }
        return;
      }
      case 'enter': {
        const ny = baselineY(S, S.half + lineStep(S));
        if (ny > hardStopY(S) + 0.01) { if (!it.silent) this.nope(); app.showPageEnd(); return; }
        const rx = rightCol(S) * pitchOf(S), lx = leftX(S);
        const frac = clamp((S.x - lx) / Math.max(1, rx - lx), 0, 1);
        const dur = it.silent || app.reducedMotion ? 0 : Math.max(140, prof.mechanics.returnMs * (0.45 + 0.55 * frac));
        const fx = app.append({ t: app.docT(), k: 'return' }, { returnMs: dur });
        if (!it.silent) { app.audio.carriageReturn(m, dur || 120, frac); app.machineView?.press('\n'); }
        if (fx.slip && !it.silent) {
          app.audio.slip(dur);
          if (!this.hinted.has('slip')) { this.hinted.add('slip'); app.ui.hint('The line spacing slipped — the Royal Classic does that', 'slip', 3000); }
        }
        this.busyFor(dur);
        if (ny > bottomLimit(S) + 0.01) app.showPageEnd();
        return;
      }
      case 'tab': {
        const c0 = colOf(S);
        const fx = app.append({ t: app.docT(), k: 'tab' }, { moveMs: it.silent ? 0 : 130 });
        if (colOf(S) === c0) { if (!it.silent) app.audio.blocked(); return; }
        if (!it.silent) { app.audio.glide(m, 130); this.busyFor(130); app.machineView?.press('\t'); }
        if (fx.bell && !it.silent) this.bell();
        return;
      }
      case 'left': case 'right': {
        const c = colOf(S) + (it.type === 'right' ? 1 : -1);
        if (it.type === 'right' && !S.mr && c > rightCol(S) && T.marginLock !== 'soft') { app.audio.blocked(); return; }
        if (it.type === 'left' && !S.mr && c < leftCol(S)) { app.audio.blocked(); return; }
        if (c < 0 || c > pageCols(S)) { app.audio.blocked(); return; }
        const fx = app.append({ t: app.docT(), k: 'moveTo', col: c, halfLine: S.half });
        if (it.type === 'right') app.audio.escapement(m, randomSeed()); else app.audio.back(m, randomSeed());
        if (fx.bell) this.bell();
        return;
      }
      case 'up': case 'down': {
        const step = (it.full ? 2 : 1) * (it.type === 'up' ? -1 : 1);
        const nh = S.half + step;
        if (nh < minHalf(S) || nh > maxHalf(S)) { app.audio.blocked(); if (it.type === 'down') app.showPageEnd(); return; }
        app.append({ t: app.docT(), k: 'platen', halfLines: step }, { feedMs: 90 });
        app.audio.platen(m, Math.abs(step));
        return;
      }
      case 'marginRelease': {
        app.append({ t: app.docT(), k: 'marginRelease' });
        app.audio.lever();
        app.ui.hint('Margin released until the next carriage return', 'mr');
        return;
      }
      case 'correct': {
        const lx = leftX(S);
        if ((!S.mr && S.x <= lx + 0.01) || S.x <= 0.01) { this.nope(); return; }
        const mode = prof.correction === 'liftoff' ? 'liftoff' : 'fluid';
        app.append({ t: app.docT(), k: 'correct', mode });
        if (mode === 'liftoff') app.audio.liftoff(m, randomSeed()); else app.audio.fluid();
        return;
      }
      case 'correctWord': {
        const w = app.deriv.findWordLeft();
        if (!w) { this.nope(); return; }
        if (prof.correction === 'fluid') {
          app.append({ t: app.docT(), k: 'correct', mode: 'fluidWord' });
          app.audio.fluid();
        } else {
          for (let guard = 0; S.x > w.x1 + 0.05 && guard < 400; guard++) app.append({ t: app.docT(), k: 'back' });
          for (let i = 0; i < w.n; i++) app.append({ t: app.docT(), k: 'correct', mode: 'liftoff' });
          app.audio.liftoff(m, randomSeed());
        }
        return;
      }
      case 'shuttle': {
        if (!prof.faces) { this.nope(); app.ui.hint('Only the Hammond Multiplex has swappable type shuttles', 'shuttle'); return; }
        const f = S.face ? 0 : 1;
        app.append({ t: app.docT(), k: 'shuttle', f });
        app.audio.shuttle(m);
        app.hammer.dirty = true;
        app.ui.hint(`${prof.faces[f]} shuttle`, 'shuttle', 1400);
        return;
      }
      case 'undo': {
        if (!T.undo) { app.audio.blocked(); app.ui.hint('Undo is off in this preset — use Backspace and overstrike, or correction', 'undo'); return; }
        if (!app.deriv.canUndo()) { app.audio.blocked(); return; }
        app.append({ t: app.docT(), k: 'undo' });
        app.audio.lever();
        return;
      }
      case 'ribbonToggle': {
        const choices = ribbonChoices(S);
        if (choices.length < 2) { app.ui.hint(`The ${prof.name} has a single-colour ribbon`, 'ribbon'); this.nope(); return; }
        const c = S.ribbon === 'red' ? choices[0] : 'red';
        app.append({ t: app.docT(), k: 'ribbonColor', c });
        app.audio.lever();
        app.ui.hint(c === 'red' ? 'Printing with the red half' : `Printing with the ${c} half`, 'ribboncolor');
        return;
      }
      case 'ribbonNew': {
        app.append(it.c ? { t: app.docT(), k: 'ribbonNew', c: it.c } : { t: app.docT(), k: 'ribbonNew' });
        app.onRibbonFitted?.();
        app.audio.lever();
        return;
      }
      case 'machine': {
        if (it.m === S.m) return;
        app.append({ t: app.docT(), k: 'machine', m: it.m });
        return;
      }
      case 'config': {
        app.append({ t: app.docT(), k: 'config', c: it.c });
        return;
      }
      case 'moveTo': {
        const c = clamp(it.col, 0, pageCols(S));
        const h = clamp(it.half, minHalf(S), maxHalf(S));
        app.append({ t: app.docT(), k: 'moveTo', col: c, halfLine: h }, { moveMs: 220 });
        app.audio.glide(m, 200);
        this.busyFor(220);
        return;
      }
      case 'newSheet': {
        app.feedNewSheet(it);
        return;
      }
      case 'trash': {
        app.performTrash(it.page, it);
        return;
      }
      case 'reinsert': {
        app.append({ t: app.docT(), k: 'sheetReinsert', page: it.page, halfLine: it.half });
        app.audio.feed(500);
        this.busyFor(300);
        return;
      }
      default:
    }
  }

  impact(f) {
    const app = this.app;
    const ev = { t: app.docT(), k: 'strike', ch: f.ch, m: f.m, ribbon: f.ribbon, p: Math.round(f.p * 100) / 100, seed: f.seed };
    if (f.noAdvance) ev.d = 1;
    const fx = app.append(ev);
    if (!f.noAdvance && !f.it.silent) app.audio.escapement(f.m, f.seed, 6);
    if (fx.bell && !f.it.silent) this.bell();
  }

  bell() {
    this.app.audio.bell(this.S.m);
    this.app.ui.bellGlow();
  }

  doJam(last, it) {
    const app = this.app;
    this.inflight = this.inflight.filter((f) => f !== last);
    last.cancelSound?.();
    app.hammer.jam(last.h && last.h.bar, it.ch, this.S.m, last.cpi);
    app.audio.jam(this.S.m);
    app.append({ t: app.docT(), k: 'jam' });
    app.ui.hint('Jammed — press Esc or click the bars to free them', 'jam');
  }

  unjam() {
    const app = this.app;
    if (!this.S.jammed) return;
    app.hammer.unjam();
    app.audio.unjam(this.S.m);
    app.append({ t: app.docT(), k: 'unjam' });
    this.busyFor(230);
    app.ui.clearHint('jam');
  }
}
