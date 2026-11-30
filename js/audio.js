// Web Audio synthesis engine. No samples: every sound is built from noise,
// filters and oscillators, randomized per strike from the strike's seed.

import { mulberry32, clamp } from './util.js';
import { machineById } from './profiles.js';

const MAX_VOICES = 48;
const dbToGain = (db) => Math.pow(10, db / 20);

export const DEFAULT_MIX = { master: 0.8, keys: 1, bell: 0.8, carriage: 0.85, ambience: 0.6, reverb: true, muted: false, bg: 'none', bgVol: 0.5 };
export const BACKGROUNDS = [['none', 'None'], ['rain', 'Rain'], ['cafe', 'Café'], ['fire', 'Fireplace'], ['clock', 'Clock']];

// ── Offline DSP for the background loops ────────────────────────────────
function biquad(type, f, Q, sr) {
  const w = (2 * Math.PI * f) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * Q);
  let b0, b1, b2;
  if (type === 'lowpass') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; }
  else if (type === 'highpass') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; }
  else { b0 = al; b1 = 0; b2 = -al; } // bandpass (peak gain = Q)
  const a0 = 1 + al;
  return [b0 / a0, b1 / a0, b2 / a0, (-2 * cs) / a0, (1 - al) / a0];
}
function filt(x, type, f, Q, sr) {
  const [b0, b1, b2, a1, a2] = biquad(type, f, Q, sr);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}
/** Make a seamless loop: the tail fades into the head. */
function loopify(x, n, fade) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = x[i];
  for (let i = 0; i < fade; i++) { const g = i / fade; out[i] = x[i] * g + x[n + i] * (1 - g); }
  return out;
}

function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
function invEase(p) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (easeInOutCubic(m) < p) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

export class AudioEngine {
  constructor(app) {
    this.app = app;
    this.ctx = null;
    this.voices = 0;
    this.mix = { ...DEFAULT_MIX };
    this.nr = mulberry32(12345);
    this.hum = null;
    this.humTimer = 0;
    this.lastActivity = 0;
    this.dropped = 0;
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  /** Create and resume the AudioContext from a user gesture; keep it warm. */
  ensure() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC({ latencyHint: 'interactive' });
        this.build();
      }
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    } catch { /* audio unavailable */ }
  }

  latencyMs() {
    if (!this.ctx) return null;
    return Math.round(((this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0)) * 1000 * 10) / 10;
  }

  build() {
    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    // White noise, 2 s, deterministic.
    this.noiseBuf = ctx.createBuffer(1, sr * 2, sr);
    const nd = this.noiseBuf.getChannelData(0);
    const r = mulberry32(777);
    for (let i = 0; i < nd.length; i++) nd[i] = r() * 2 - 1;
    // Paper-tear texture: crackle impulses in shaped noise.
    const tl = Math.round(sr * 0.62);
    this.tearBuf = ctx.createBuffer(1, tl, sr);
    const td = this.tearBuf.getChannelData(0);
    let crack = 0;
    for (let i = 0; i < tl; i++) {
      const t = i / tl;
      const env = Math.min(1, t / 0.06) * Math.pow(1 - t, 1.4);
      if (r() < 0.004) crack = 0.6 + r() * 0.8;
      crack *= 0.992;
      td[i] = (r() * 2 - 1) * env * (0.35 + crack);
    }
    // Paper crumple: two squeezes of dense crackle, then a looser settle.
    const cl = Math.round(sr * 0.75);
    this.crumpleBuf = ctx.createBuffer(1, cl, sr);
    const cd = this.crumpleBuf.getChannelData(0);
    let grain = 0, gAmp = 0;
    for (let i = 0; i < cl; i++) {
      const t = i / cl;
      const dens = 0.0025 + 0.03 * (Math.exp(-((t - 0.18) ** 2) / 0.006) + 0.8 * Math.exp(-((t - 0.5) ** 2) / 0.01)) + 0.004 * (1 - t);
      if (r() < dens) { grain = Math.round(sr * (0.0008 + r() * 0.004)); gAmp = 0.3 + r() * 0.9; }
      let v = (r() * 2 - 1) * 0.04 * (1 - t);
      if (grain > 0) { v += (r() * 2 - 1) * gAmp * (grain / (sr * 0.004)); grain--; }
      cd[i] = v;
    }
    // Mechanism rattle: sparse micro-impacts whose density decays — linkages and the frame settling.
    const rl = Math.round(sr * 0.32);
    this.rattleBuf = ctx.createBuffer(1, rl, sr);
    const rd = this.rattleBuf.getChannelData(0);
    let rg = 0, ra = 0;
    for (let i = 0; i < rl; i++) {
      const t = i / sr;
      if (r() < 0.012 * Math.exp(-t / 0.05) + 0.0008) { rg = Math.round(sr * (0.0004 + r() * 0.0012)); ra = 0.4 + r() * 0.6; }
      let v = (r() * 2 - 1) * 0.22;
      if (rg > 0) { v += (r() * 2 - 1) * ra; rg--; }
      rd[i] = v * Math.exp(-t / 0.07);
    }
    // Stepper motor: a fast train of tiny clicks (the daisywheel and platen steppers).
    const sl = Math.round(sr * 0.12);
    this.stepBuf = ctx.createBuffer(1, sl, sr);
    const sd = this.stepBuf.getChannelData(0);
    const per = sr / 1750;
    for (let i = 0; i < sl; i++) {
      const ph = (i % per) / per;
      const click = ph < 0.12 ? (1 - ph / 0.12) : 0;
      sd[i] = ((r() * 2 - 1) * 0.5 + 0.5) * click * (0.7 + 0.3 * Math.sin(i / per * 0.7));
    }
    // Graph.
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -12; this.comp.knee.value = 8; this.comp.ratio.value = 4;
    this.comp.attack.value = 0.002; this.comp.release.value = 0.12;
    this.comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(this.comp);
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = this.makeIR();
    this.reverbOut = ctx.createGain();
    this.convolver.connect(this.reverbOut);
    this.reverbOut.connect(this.master);
    this.send = ctx.createGain();
    this.send.gain.value = 0.1;
    this.send.connect(this.convolver);
    this.buses = {};
    for (const b of ['keys', 'bell', 'carriage', 'ambience']) {
      const g = ctx.createGain();
      g.connect(this.master);
      g.connect(this.send);
      this.buses[b] = g;
    }
    this.applyMix();
  }

  makeIR() {
    const ctx = this.ctx, sr = ctx.sampleRate;
    const len = Math.round(sr * 0.6);
    const ir = ctx.createBuffer(2, len, sr);
    const pre = Math.round(sr * 0.006);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      const r = mulberry32(99 + ch);
      let lp = 0;
      for (let i = pre; i < len; i++) {
        const t = (i - pre) / sr;
        // Dense, irregular noise decay, darkening over time: diffuse, no pitch.
        const k = 0.35 + 0.5 * Math.min(1, t / 0.25);
        lp = lp * k + (r() * 2 - 1) * (1 - k);
        d[i] = lp * Math.exp(-t / 0.13) * 0.9 * Math.min(1, t / 0.004);
      }
    }
    return ir;
  }

  setMix(m) { this.mix = { ...this.mix, ...m }; this.applyMix(); }

  // ── background sounds ────────────────────────────────────────────────

  /** Build one loop (once): every sound here is synthesized, nothing is sampled. */
  bgBuffer(kind) {
    this.bgCache = this.bgCache || {};
    if (this.bgCache[kind]) return this.bgCache[kind];
    const ctx = this.ctx, sr = ctx.sampleRate;
    const secs = kind === 'clock' ? 2 : kind === 'cafe' ? 10 : 8;
    const n = Math.round(sr * secs), fade = kind === 'clock' ? 1 : Math.round(sr * 0.6);
    const buf = ctx.createBuffer(2, n, sr);
    for (let ch = 0; ch < 1; ch++) {
      const r = mulberry32(4242 + ch * 99 + kind.length * 7);
      const len = n + fade;
      const noise = () => { const a = new Float32Array(len); for (let i = 0; i < len; i++) a[i] = r() * 2 - 1; return a; };
      const out = new Float32Array(len);
      const add = (a, g) => { for (let i = 0; i < len; i++) out[i] += a[i] * g; };
      if (kind === 'rain') {
        // A steady wash, a distant low roar, and hundreds of individual drops.
        add(filt(filt(noise(), 'highpass', 400, 0.7, sr), 'lowpass', 6000, 0.7, sr), 0.1);
        add(filt(noise(), 'lowpass', 260, 0.7, sr), 0.12);
        const drops = new Float32Array(len);
        for (let k = 0; k < 260 * secs / 8; k++) {
          const at = Math.floor(r() * len), d = Math.floor(sr * (0.002 + r() * 0.005)), amp = 0.04 + Math.pow(r(), 3) * 0.5;
          for (let i = 0; i < d && at + i < len; i++) drops[at + i] += (r() * 2 - 1) * amp * Math.exp(-i / (d * 0.3));
        }
        add(filt(drops, 'highpass', 1500, 0.7, sr), 1);
      } else if (kind === 'cafe') {
        // Room tone, a murmur of voices (filtered noise with syllable rhythm), and the odd cup.
        add(filt(noise(), 'lowpass', 1100, 0.7, sr), 0.05);
        for (let v = 0; v < 5; v++) {
          const f0 = 350 + r() * 2000, q = 1.4 + r() * 1.6, rate = 3 + r() * 3;
          const voice = filt(noise(), 'bandpass', f0, q, sr);
          let on = r() < 0.5, next = Math.floor(sr * (0.5 + r() * 2)), ph = r() * 6.28;
          for (let i = 0; i < len; i++) {
            if (--next <= 0) { on = !on; next = Math.floor(sr * (on ? 1 + r() * 2.5 : 0.4 + r() * 1.8)); }
            ph += (2 * Math.PI * rate) / sr;
            const syl = Math.max(0, Math.sin(ph)) ** 1.5;
            voice[i] *= on ? syl : 0;
          }
          add(filt(voice, 'lowpass', 3000, 0.7, sr), 0.07);
        }
        for (let k = 0; k < 4; k++) {
          const at = Math.floor(r() * (len - sr)), amp = 0.02 + r() * 0.03, fs = [3100 + r() * 400, 5200 + r() * 600, 7900];
          for (let i = 0; i < sr * 0.25; i++) {
            const t = i / sr;
            out[at + i] += fs.reduce((sum, f, j) => sum + Math.sin(2 * Math.PI * f * t) / (j + 1), 0) * amp * Math.exp(-t / 0.05);
          }
        }
      } else if (kind === 'fire') {
        // A low roar, a soft hiss, and crackles that come in little bursts.
        const brown = new Float32Array(len);
        let b = 0;
        for (let i = 0; i < len; i++) { b = b * 0.995 + (r() * 2 - 1) * 0.1; brown[i] = b; }
        add(filt(brown, 'lowpass', 320, 0.7, sr), 0.18);
        add(filt(noise(), 'highpass', 3000, 0.7, sr), 0.012);
        const cr = new Float32Array(len);
        for (let k = 0; k < 7 * secs; k++) {
          const at = Math.floor(r() * len), burst = 1 + Math.floor(r() * 4), amp = 0.08 + Math.pow(r(), 2.5) * 0.8;
          for (let j = 0; j < burst; j++) {
            const st = at + Math.floor(r() * sr * 0.02), d = Math.floor(sr * (0.0003 + r() * 0.0012));
            for (let i = 0; i < d && st + i < len; i++) cr[st + i] += (r() * 2 - 1) * amp;
          }
        }
        add(filt(cr, 'highpass', 900, 0.7, sr), 1);
      } else if (kind === 'clock') {
        // Tick … tock: two short, slightly different escapement clicks a second apart.
        for (const [at, f, a] of [[0.05, 3600, 0.3], [1.05, 2700, 0.26]]) {
          const click = new Float32Array(len);
          const st = Math.floor(sr * at);
          for (let i = 0; i < sr * 0.012; i++) click[st + i] = (r() * 2 - 1) * Math.exp(-i / (sr * 0.0012));
          add(filt(click, 'bandpass', f, 2, sr), a);
          add(filt(click.slice(), 'lowpass', 900, 0.7, sr), a * 0.3);
        }
      }
      const loop = loopify(out, n, fade);
      // Level: each sound to its own target, so switching between them doesn't jump in volume.
      let sum = 0, pk = 0;
      for (let i = 0; i < n; i++) { sum += loop[i] * loop[i]; pk = Math.max(pk, Math.abs(loop[i])); }
      const rms = Math.sqrt(sum / n) || 1;
      const gain = kind === 'clock' ? 0.22 / (pk || 1) : ({ rain: 0.05, cafe: 0.045, fire: 0.05 }[kind] || 0.04) / rms;
      for (let i = 0; i < n; i++) loop[i] = Math.max(-0.95, Math.min(0.95, loop[i] * gain));
      buf.getChannelData(0).set(loop);
      // The other ear hears the same loop from another point in time: wide, and half the work.
      const right = buf.getChannelData(1), off = kind === 'clock' ? 0 : Math.floor(n * 0.37);
      for (let i = 0; i < n; i++) right[i] = loop[(i + off) % n];
    }
    this.bgCache[kind] = buf;
    return buf;
  }

  /** Start, switch or stop the background loop to match the mix. */
  syncBackground() {
    if (!this.ctx) return;
    const want = this.mix.bg && this.mix.bg !== 'none' ? this.mix.bg : null;
    const t = this.ctx.currentTime;
    if (this.bg && this.bg.kind !== want) {
      const old = this.bg;
      old.g.gain.setTargetAtTime(0, t, 0.25);
      setTimeout(() => { try { old.src.stop(); old.g.disconnect(); } catch { /* */ } }, 1500);
      this.bg = null;
    }
    if (!want) return;
    if (!this.bg) {
      // Building a loop takes a moment: never on the keystroke that wakes the audio up.
      if (!this.bgCache?.[want]) {
        clearTimeout(this.bgTimer);
        this.bgTimer = setTimeout(() => { if (this.ctx && this.mix.bg === want) { this.bgBuffer(want); this.syncBackground(); } }, 120);
        return;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = this.bgBuffer(want);
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(g); g.connect(this.master);
      src.start();
      this.bg = { kind: want, src, g };
    }
    this.bg.g.gain.setTargetAtTime((this.mix.bgVol ?? 0.5) * 0.9, t, 0.3);
  }

  applyMix() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const m = this.mix;
    this.master.gain.setTargetAtTime(m.muted ? 0 : m.master, t, 0.02);
    for (const b of ['keys', 'bell', 'carriage', 'ambience']) this.buses[b].gain.setTargetAtTime(m[b], t, 0.02);
    this.reverbOut.gain.setTargetAtTime(m.reverb ? 1 : 0, t, 0.05);
    this.syncBackground();
  }

  // ── building blocks ──────────────────────────────────────────────────

  canPlay(n = 1) {
    if (!this.ready) return false;
    if (this.voices + n > MAX_VOICES) { this.dropped++; return false; }
    return true;
  }

  track(node) {
    this.voices++;
    node.onended = () => { this.voices--; try { node.disconnect(); } catch { /* */ } };
  }

  /**
   * One enveloped sound: source → filters → gain → out.
   * o: { src: 'noise'|'tear'|osc type, freq, freqTo, glideTau, filters: [[type, f, Q, fTo]], peak, attack, tau, dur, out }
   */
  hit(t, o) {
    const ctx = this.ctx;
    const attack = o.attack ?? 0.0008;
    const tau = o.tau ?? 0.01;
    const dur = o.dur ?? attack + tau * 7 + 0.005;
    let src;
    if (o.src === 'noise' || o.src === 'tear' || o.src === 'crumple' || o.src === 'rattle' || o.src === 'step') {
      src = ctx.createBufferSource();
      src.buffer = o.src === 'tear' ? this.tearBuf : o.src === 'crumple' ? this.crumpleBuf : o.src === 'rattle' ? this.rattleBuf : o.src === 'step' ? this.stepBuf : this.noiseBuf;
      if (o.rate) src.playbackRate.value = o.rate;
      const off = o.src === 'noise' ? this.nr() * 1.6 : 0;
      src.start(t, off, Math.min(dur, src.buffer.duration - off));
    } else {
      src = ctx.createOscillator();
      src.type = o.src || 'sine';
      src.frequency.setValueAtTime(o.freq, t);
      if (o.freqTo) src.frequency.setTargetAtTime(o.freqTo, t, o.glideTau ?? 0.02);
      if (o.detune) src.detune.value = o.detune;
      src.start(t);
      src.stop(t + dur);
    }
    this.track(src);
    let node = src;
    for (const f of o.filters || []) {
      const b = ctx.createBiquadFilter();
      b.type = f[0];
      b.frequency.setValueAtTime(clamp(f[1], 20, 20000), t);
      if (f[3]) b.frequency.exponentialRampToValueAtTime(clamp(f[3], 20, 20000), t + dur);
      b.Q.value = f[2] ?? 0.7;
      node.connect(b);
      node = b;
    }
    const g = ctx.createGain();
    if (o.curve) {
      const c = new Float32Array(o.curve.length + 1);
      c[0] = 0;
      o.curve.forEach((v, i) => { c[i + 1] = v * o.peak; });
      c[c.length - 1] = 0;
      g.gain.value = 0;
      g.gain.setValueCurveAtTime(c, t, dur);
    } else {
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(o.peak, t + attack);
      g.gain.setTargetAtTime(0, t + attack, tau);
    }
    node.connect(g);
    g.connect(o.out);
    return src;
  }

  voiceGain(bus) {
    const g = this.ctx.createGain();
    g.connect(this.buses[bus]);
    return g;
  }

  rng(seed) { return mulberry32((seed ^ 0x51ab51ab) >>> 0); }

  at(delayMs = 0, r) {
    const jitter = r ? 0.003 + (r() - 0.5) * 0.006 : 0.002;
    return this.ctx.currentTime + Math.max(0, delayMs) / 1000 + jitter;
  }

  // ── keystroke layers ─────────────────────────────────────────────────

  /** Key-down: the key lever travelling and the linkage engaging — a soft, dry click (at keydown). */
  thock(machineId, seed, isCap) {
    if (!this.canPlay(4)) return;
    const sp = machineById(machineId).sound;
    const r = this.rng(seed);
    const pv = 1 + (r() - 0.5) * 0.08, gv = dbToGain((r() - 0.5) * 6) * sp.master * (sp.thock.gain ?? 1);
    const t = this.at(0, r);
    const out = this.buses.keys;
    this.hit(t, { src: 'noise', filters: [['bandpass', Math.min(3200, sp.thock.cutoff) * pv, 0.9], ['lowpass', 7000, 0.5]], peak: 0.42 * gv, attack: 0.0006, tau: 0.0025, out });
    this.hit(t + 0.004, { src: 'noise', filters: [['highpass', 2400 * pv, 0.7], ['lowpass', 6500, 0.5]], peak: 0.12 * gv, attack: 0.0004, tau: 0.0014, out });
    this.hit(t, { src: 'noise', filters: [['lowpass', 300, 0.5]], peak: 0.07 * gv, attack: 0.002, tau: 0.005, out });
    if (isCap) {
      // Shift: the whole type segment drops — a heavier, unpitched clunk.
      this.hit(t, { src: 'noise', filters: [['bandpass', 520 * pv, 0.8]], peak: 0.7 * gv, attack: 0.002, tau: 0.009, out });
      this.hit(t + 0.006, { src: 'noise', filters: [['bandpass', 2200 * pv, 1.4]], peak: 0.22 * gv, attack: 0.0005, tau: 0.003, out });
    }
  }

  /**
   * Strike at hammer impact, scheduled `delayMs` ahead. slotNorm in [-1, 1]
   * shifts the filters slightly for outer fan slots. Returns a cancel function.
   * Built from noise only: a broadband crack centred at 3–8 kHz, short low-Q
   * metallic bands, an unpitched platen thud, bounces, and the bar landing on its rest.
   */
  strike(machineId, seed, delayMs, slotNorm = 0) {
    if (!this.canPlay(10)) return () => {};
    const prof = machineById(machineId);
    const sp = prof.sound;
    const style = sp.style || (prof.kind === 'element' ? 'ball' : 'bar');
    if (style === 'daisy') return this.daisyStrike(prof, seed, delayMs);
    if (style === 'noiseless') return this.noiselessStrike(prof, seed, delayMs);
    if (style === 'hammond') return this.hammondStrike(prof, seed, delayMs);
    const r = this.rng(seed + 1);
    const electric = style === 'ball' || style === 'ebar';
    const bodyMul = sp.body ?? 1, rattleMul = sp.rattle ?? 1;
    const pv = 1 + (r() - 0.5) * (electric ? 0.03 : 0.08), gv = dbToGain((r() - 0.5) * (electric ? 2 : 6)) * sp.master;
    const shift = (1 + slotNorm * 0.06) * pv * (style === 'iron' ? 0.82 : 1);
    const t = this.at(delayMs, r);
    const vg = this.voiceGain('keys');
    const br = sp.strike.brightness;
    // The crack: type slug on ribbon, paper and platen.
    this.hit(t, { src: 'noise', filters: [['highpass', (1300 + 600 * br) * shift, 0.6], ['lowpass', 5600 + 2300 * br, 0.5]], peak: (electric ? 0.75 : 1.05) * gv, attack: 0.0003, tau: electric ? 0.0022 : 0.0028, out: vg });
    this.hit(t, { src: 'noise', filters: [['bandpass', (1900 + 500 * br) * shift, 1]], peak: (electric ? 0.5 : 0.55) * gv, attack: 0.0004, tau: 0.004, out: vg });
    // Metallic character: low-Q noise bands, short, so they rattle rather than ring.
    sp.strike.partials.forEach((f, i) => {
      const fq = Math.min(9500, f * 1.8 * shift * (1 + (r() - 0.5) * 0.04));
      this.hit(t + i * 0.0004, { src: 'noise', filters: [['bandpass', fq, 2.4]], peak: (0.6 / Math.sqrt(i + 1)) * gv * (0.5 + br * 0.5), attack: 0.0004, tau: (electric ? 0.004 : 0.006) + sp.strike.decay * 0.06, out: vg });
    });
    // Platen thud: unpitched low noise, no sine.
    this.hit(t, { src: 'noise', filters: [['lowpass', sp.strike.knockHz * 2.6, 0.5]], peak: 0.32 * gv, attack: 0.001, tau: 0.007, out: vg });
    this.hit(t + 0.001, { src: 'noise', filters: [['bandpass', sp.strike.knockHz * 7, 0.9]], peak: 0.18 * gv, attack: 0.001, tau: 0.004, out: vg });
    if (style === 'ball') {
      // Selectric: the ball's rounder, damped "tock".
      this.hit(t, { src: 'noise', filters: [['bandpass', 1500 * pv, 1.1]], peak: 0.5 * gv, attack: 0.0006, tau: 0.005, out: vg });
    } else {
      // Bounces and linkage rattle right after the hit (smaller on a power-driven bar).
      const bm = style === 'ebar' ? 0.55 : 1;
      const b1 = 0.006 + r() * 0.005, b2 = b1 + 0.008 + r() * 0.008;
      this.hit(t + b1, { src: 'noise', filters: [['highpass', 2400 * shift, 0.7]], peak: 0.32 * gv * bm, attack: 0.0003, tau: 0.0016, out: vg });
      this.hit(t + b2, { src: 'noise', filters: [['bandpass', 4200 * shift, 2]], peak: 0.16 * gv * bm, attack: 0.0003, tau: 0.0013, out: vg });
    }
    if (style === 'ebar') {
      // The power roll snapping the bar: a short, dull clunk under the crack.
      this.hit(t - 0.004, { src: 'noise', filters: [['bandpass', 280, 0.8]], peak: 0.3 * gv, attack: 0.001, tau: 0.008, out: vg });
    } else if (style === 'iron') {
      // Cast-iron frame: a heavier, longer thud.
      this.hit(t + 0.001, { src: 'noise', filters: [['lowpass', 170, 0.5]], peak: 0.42 * gv, attack: 0.002, tau: 0.016, out: vg });
    }
    // The machine body and linkages keep going for a while: an unpitched low tail and a mechanical rattle.
    this.hit(t + 0.002, { src: 'noise', filters: [['lowpass', 230, 0.5]], peak: (electric ? 0.3 : 0.48) * gv * bodyMul, attack: 0.004, tau: 0.035, out: vg });
    this.hit(t + 0.003, { src: 'rattle', filters: [['highpass', 1100 * shift, 0.6], ['lowpass', 8000, 0.5]], peak: (electric ? 0.18 : 0.36) * gv * (0.7 + 0.5 * br) * rattleMul, attack: 0.002, tau: electric ? 0.03 : 0.055, out: vg });
    // The bar falling back onto its felt rest.
    const ret = prof.mechanics.hammerReturnMs / 1000;
    this.hit(t + ret * (0.85 + r() * 0.2), { src: 'noise', filters: [['bandpass', electric ? 900 : 1300 * pv, 0.9]], peak: (electric ? 0.12 : 0.26) * gv, attack: 0.0008, tau: 0.004, out: vg });
    this.hit(t + ret * (0.9 + r() * 0.15), { src: 'noise', filters: [['highpass', 3000, 0.7]], peak: 0.1 * gv, attack: 0.0004, tau: 0.0015, out: vg });
    return () => {
      try { vg.gain.cancelScheduledValues(0); vg.gain.setValueAtTime(0, this.ctx.currentTime); } catch { /* */ }
    };
  }

  _cancel(vg) {
    return () => { try { vg.gain.cancelScheduledValues(0); vg.gain.setValueAtTime(0, this.ctx.currentTime); } catch { /* */ } };
  }

  /**
   * Daisywheel: the stepper spins the wheel (a short buzz while the key is
   * down), then a solenoid hammer snaps the petal onto the ribbon — a hard,
   * small click with a plastic edge, very little body.
   */
  daisyStrike(prof, seed, delayMs) {
    const sp = prof.sound;
    const r = this.rng(seed + 1);
    const gv = dbToGain((r() - 0.5) * 1.5) * sp.master;
    const t0 = this.at(0, r), t = this.at(delayMs, r) + 0.004;
    const vg = this.voiceGain('keys');
    const spin = Math.max(0.012, t - t0 - 0.002);
    this.hit(t0, { src: 'step', rate: 0.8 + r() * 0.5, filters: [['bandpass', 2300, 0.8], ['highpass', 700, 0.6]], peak: 0.2 * gv, attack: 0.002, dur: spin, curve: [0.5, 1, 1, 0.6], out: vg });
    this.hit(t, { src: 'noise', filters: [['highpass', 2600, 0.6], ['lowpass', 9500, 0.5]], peak: 0.95 * gv, attack: 0.0002, tau: 0.0012, out: vg });
    this.hit(t, { src: 'noise', filters: [['bandpass', 3300 * (sp.strike.brightness + 0.2), 1.4]], peak: 0.45 * gv, attack: 0.0003, tau: 0.002, out: vg });
    this.hit(t, { src: 'noise', filters: [['lowpass', 520, 0.5]], peak: 0.24 * gv, attack: 0.0008, tau: 0.005, out: vg });
    this.hit(t + 0.001, { src: 'noise', filters: [['lowpass', 260, 0.5]], peak: 0.2 * gv * (sp.body ?? 1), attack: 0.003, tau: 0.02, out: vg });
    this.hit(t + 0.002, { src: 'rattle', filters: [['highpass', 1500, 0.6], ['lowpass', 9000, 0.5]], peak: 0.13 * gv * (sp.rattle ?? 1), attack: 0.001, tau: 0.022, out: vg });
    // Solenoid release.
    this.hit(t + 0.011 + r() * 0.003, { src: 'noise', filters: [['highpass', 3200, 0.7]], peak: 0.13 * gv, attack: 0.0003, tau: 0.001, out: vg });
    return this._cancel(vg);
  }

  /**
   * Remington Noiseless: the bar is pressed, not thrown. A soft, broadband
   * pressed click over a muffled low thud — damped, but not boxy: no narrow band.
   */
  noiselessStrike(prof, seed, delayMs) {
    const sp = prof.sound;
    const r = this.rng(seed + 1);
    const pv = 1 + (r() - 0.5) * 0.06, gv = dbToGain((r() - 0.5) * 3) * sp.master;
    const t = this.at(delayMs, r);
    const vg = this.voiceGain('keys');
    this.hit(t, { src: 'noise', filters: [['highpass', 1400 * pv, 0.6], ['lowpass', 5200, 0.5]], peak: 0.3 * gv, attack: 0.0006, tau: 0.0016, out: vg });
    this.hit(t, { src: 'noise', filters: [['lowpass', 1100 * pv, 0.5]], peak: 0.55 * gv, attack: 0.0015, tau: 0.006, out: vg });
    this.hit(t + 0.001, { src: 'noise', filters: [['bandpass', 2400 * pv, 0.7]], peak: 0.12 * gv, attack: 0.0006, tau: 0.003, out: vg });
    this.hit(t + 0.002, { src: 'noise', filters: [['lowpass', 210, 0.5]], peak: 0.32 * gv * (sp.body ?? 1), attack: 0.004, tau: 0.025, out: vg });
    this.hit(t + 0.003, { src: 'rattle', filters: [['highpass', 900, 0.6], ['lowpass', 6000, 0.5]], peak: 0.16 * gv * (sp.rattle ?? 1), attack: 0.002, tau: 0.03, out: vg });
    const ret = prof.mechanics.hammerReturnMs / 1000;
    const tr = t + ret * (0.9 + r() * 0.15);
    this.hit(tr, { src: 'noise', filters: [['lowpass', 900, 0.6]], peak: 0.12 * gv, attack: 0.001, tau: 0.004, out: vg });
    this.hit(tr, { src: 'noise', filters: [['highpass', 2500, 0.6]], peak: 0.05 * gv, attack: 0.0005, tau: 0.0012, out: vg });
    return this._cancel(vg);
  }

  /**
   * Hammond: the shuttle turns (a brief whirr), then the hammer hits the
   * paper from behind against the type — a woody "tock", duller than a typebar.
   */
  hammondStrike(prof, seed, delayMs) {
    const sp = prof.sound;
    const r = this.rng(seed + 1);
    const pv = 1 + (r() - 0.5) * 0.06, gv = dbToGain((r() - 0.5) * 2) * sp.master;
    const t0 = this.at(0, r), t = this.at(delayMs, r);
    const vg = this.voiceGain('keys');
    this.hit(t0 + 0.004, { src: 'noise', filters: [['bandpass', 2500 * pv, 1.2]], peak: 0.08 * gv, attack: 0.004, dur: Math.max(0.02, t - t0 - 0.006), curve: [0.4, 1, 0.8, 0.3], out: vg });
    this.hit(t, { src: 'noise', filters: [['bandpass', 1300 * pv, 0.9]], peak: 0.9 * gv, attack: 0.0005, tau: 0.0035, out: vg });
    this.hit(t, { src: 'noise', filters: [['highpass', 1800 * pv, 0.6], ['lowpass', 6000, 0.5]], peak: 0.55 * gv, attack: 0.0003, tau: 0.002, out: vg });
    this.hit(t, { src: 'noise', filters: [['lowpass', 300, 0.5]], peak: 0.4 * gv, attack: 0.001, tau: 0.009, out: vg });
    this.hit(t + 0.002, { src: 'noise', filters: [['lowpass', 220, 0.5]], peak: 0.4 * gv * (sp.body ?? 1), attack: 0.004, tau: 0.03, out: vg });
    this.hit(t + 0.003, { src: 'rattle', filters: [['highpass', 1200, 0.6], ['lowpass', 7500, 0.5]], peak: 0.2 * gv * (sp.rattle ?? 1), attack: 0.002, tau: 0.04, out: vg });
    this.hit(t + 0.045 + r() * 0.01, { src: 'noise', filters: [['bandpass', 2000, 1.2]], peak: 0.15 * gv, attack: 0.0005, tau: 0.002, out: vg });
    return this._cancel(vg);
  }

  /** Escapement tick when the carriage steps. */
  escapement(machineId, seed, delayMs = 0) {
    if (!this.canPlay(2)) return;
    const sp = machineById(machineId).sound;
    const r = this.rng(seed + 2);
    const t = this.at(delayMs, r);
    const out = this.buses.carriage;
    const pv = 1 + (r() - 0.5) * 0.08;
    if (sp.style === 'daisy') {
      // The carrier's stepper nudging along one column.
      this.hit(t, { src: 'step', rate: 1.3, filters: [['bandpass', 1500, 0.8]], peak: 0.12 * sp.master, attack: 0.001, dur: 0.012, curve: [1, 0.6, 0], out });
      this.hit(t + 0.01, { src: 'noise', filters: [['lowpass', 900, 0.6]], peak: 0.1 * sp.master, attack: 0.0008, tau: 0.003, out });
      return;
    }
    if (sp.style === 'noiseless') {
      this.hit(t, { src: 'noise', filters: [['bandpass', 3600 * pv, 3]], peak: 0.14 * sp.master, attack: 0.0004, tau: 0.0018, out });
      return;
    }
    this.hit(t, { src: 'noise', filters: [['bandpass', 5400 * pv, 5]], peak: 0.4 * sp.master, attack: 0.0003, tau: 0.0016, out });
    this.hit(t + 0.006, { src: 'noise', filters: [['bandpass', 4100 * pv, 6]], peak: 0.16 * sp.master, attack: 0.0003, tau: 0.0014, out });
  }

  space(machineId, seed) {
    if (!this.canPlay(6)) return;
    const sp = machineById(machineId).sound;
    if (sp.style === 'daisy') { this.keyClick(machineId); this.escapement(machineId, seed, 14); return; }
    const r = this.rng(seed + 3);
    const t = this.at(0, r);
    const gv = dbToGain((r() - 0.5) * 4) * sp.master * (sp.style === 'noiseless' ? 0.6 : 1);
    const out = this.buses.keys;
    // The wide bar hitting its stop: broadband, a little lower and softer than a letter, no strike crack.
    this.hit(t, { src: 'noise', filters: [['highpass', 900, 0.6], ['lowpass', 7000, 0.5]], peak: 1.25 * gv, attack: 0.0006, tau: 0.003, out });
    this.hit(t, { src: 'noise', filters: [['bandpass', sp.space.bodyHz * 3.5, 0.8]], peak: 0.9 * gv, attack: 0.001, tau: 0.007, out });
    this.hit(t, { src: 'noise', filters: [['lowpass', 380, 0.5]], peak: 0.7 * gv, attack: 0.0015, tau: 0.01, out });
    this.hit(t + 0.009 + r() * 0.004, { src: 'noise', filters: [['bandpass', 3000, 1.5]], peak: 0.15 * gv, attack: 0.0004, tau: 0.002, out });
    this.hit(t + 0.002, { src: 'noise', filters: [['lowpass', 260, 0.5]], peak: 0.25 * gv, attack: 0.004, tau: 0.022, out });
    this.hit(t + 0.003, { src: 'rattle', filters: [['bandpass', 1800, 0.6]], peak: 0.22 * gv, attack: 0.002, tau: 0.02, out });
    this.escapement(machineId, seed, 18);
  }

  back(machineId, seed) {
    if (!this.canPlay(4)) return;
    const sp = machineById(machineId).sound;
    const r = this.rng(seed + 4);
    const t = this.at(0, r);
    const out = this.buses.carriage;
    const m = sp.master;
    if (sp.style === 'daisy') {
      this.keyClick(machineId);
      this.hit(t + 0.012, { src: 'step', rate: 1.1, filters: [['bandpass', 1600, 0.8]], peak: 0.13 * m, attack: 0.001, dur: 0.016, curve: [1, 0.7, 0], out });
      return;
    }
    // Key click, then the carriage pulled back a notch: two dry clacks.
    this.hit(t, { src: 'noise', filters: [['bandpass', 2600, 1.2]], peak: 0.45 * m, attack: 0.0005, tau: 0.0022, out });
    this.hit(t + 0.014, { src: 'noise', filters: [['highpass', 1500, 0.7], ['lowpass', 7000, 0.5]], peak: 0.5 * m, attack: 0.0004, tau: 0.0025, out });
    this.hit(t + 0.016, { src: 'noise', filters: [['bandpass', 4300, 3]], peak: 0.25 * m, attack: 0.0004, tau: 0.0018, out });
    this.hit(t + 0.014, { src: 'noise', filters: [['lowpass', 400, 0.5]], peak: 0.14 * m, attack: 0.001, tau: 0.006, out });
    this.hit(t + 0.016, { src: 'rattle', filters: [['highpass', 1500, 0.6]], peak: 0.2 * m, attack: 0.002, tau: 0.018, out });
  }

  bell(machineId) {
    if (!this.canPlay(7)) return;
    const sp = machineById(machineId).sound;
    if (sp.bell.beep) { this.beep(machineId, sp.bell.beep); return; }
    const r = this.rng(Date.now() & 0xffff);
    const t = this.at(0, r);
    const out = this.buses.bell;
    const base = sp.bell.baseHz * (1 + (r() - 0.5) * 0.01);
    const gains = [1, 0.55, 0.32, 0.18, 0.1];
    sp.bell.ratios.forEach((ratio, i) => {
      const f = base * ratio;
      if (f > 16000) return;
      this.hit(t, { src: 'sine', freq: f, peak: 0.26 * gains[i] * sp.master, attack: 0.001, tau: sp.bell.decay / 3 / (1 + i * 0.85), dur: sp.bell.decay * 1.2, out });
    });
    // A detuned twin of the fundamental for shimmer.
    this.hit(t, { src: 'sine', freq: base + 1.7, peak: 0.1 * sp.master, attack: 0.001, tau: sp.bell.decay / 3, dur: sp.bell.decay * 1.2, out });
    this.hit(t, { src: 'noise', filters: [['highpass', 4200, 0.7]], peak: 0.25 * sp.master, attack: 0.0003, tau: 0.0025, out });
  }

  /** Carriage return: lever clunk, ratchet that follows the carriage speed, slide noise, stop thud. */
  carriageReturn(machineId, durMs, frac = 1) {
    if (!this.canPlay(10)) return;
    const prof = machineById(machineId);
    const sp = prof.sound;
    const r = this.rng((Date.now() >>> 3) & 0xffff);
    const t = this.at(0, r);
    const dur = durMs / 1000;
    const out = this.buses.carriage;
    const m = sp.master;
    const speed0 = Array.from({ length: 32 }, (_, i) => { const x = i / 31; return Math.sin(Math.PI * x) ** 0.8; });
    if (sp.ret.motor) {
      // Electronic: the platen stepper feeds a line, the carrier motor whirs back, a soft stop.
      this.keyClick(machineId);
      this.hit(t + 0.01, { src: 'step', rate: 0.9, filters: [['bandpass', 1900, 0.7]], peak: 0.16 * m, attack: 0.002, dur: 0.07, curve: [0.6, 1, 1, 0.8, 0.3], out });
      this.hit(t + 0.02, { src: 'sawtooth', freq: 190, freqTo: 380, glideTau: dur / 3, filters: [['lowpass', 900, 0.7]], peak: 0.05 * m, attack: 0.02, dur, curve: speed0, out });
      this.hit(t + 0.02, { src: 'noise', filters: [['bandpass', sp.ret.slideCutoff, 1, sp.ret.slideCutoff * 1.5]], peak: 0.1 * m, attack: 0.02, dur, curve: speed0, out });
      this.hit(t + dur + 0.02, { src: 'noise', filters: [['lowpass', 480, 0.6]], peak: 0.3 * m, attack: 0.001, tau: 0.008, out });
      this.hit(t + dur + 0.02, { src: 'noise', filters: [['highpass', 2000, 0.6]], peak: 0.12 * m, attack: 0.0005, tau: 0.002, out });
      return;
    }
    if (sp.ret.treadle) {
      // Sholes & Glidden: the carriage return is a foot treadle — a big wooden thunk first.
      this.hit(t, { src: 'noise', filters: [['lowpass', 240, 0.5]], peak: 0.95 * m, attack: 0.003, tau: 0.026, out });
      this.hit(t + 0.004, { src: 'noise', filters: [['highpass', 700, 0.6], ['lowpass', 5000, 0.5]], peak: 0.35 * m, attack: 0.0008, tau: 0.006, out });
      this.hit(t + 0.006, { src: 'rattle', filters: [['highpass', 800, 0.6], ['lowpass', 7000, 0.5]], peak: 0.25 * m, attack: 0.002, tau: 0.04, out });
    }
    // Line-feed lever clunk: unpitched.
    this.hit(t, { src: 'noise', filters: [['lowpass', 600, 0.5]], peak: 0.4 * m, attack: 0.0015, tau: 0.012, out });
    this.hit(t, { src: 'noise', filters: [['highpass', 1200, 0.6], ['lowpass', 6500, 0.5]], peak: 0.45 * m, attack: 0.0005, tau: 0.003, out });
    this.hit(t + 0.012, { src: 'noise', filters: [['bandpass', 2600, 2.5]], peak: 0.3 * m, attack: 0.0005, tau: 0.004, out });
    const speed = Array.from({ length: 32 }, (_, i) => { const x = i / 31; return Math.sin(Math.PI * x) ** 0.8; });
    if (sp.ret.ticks > 0) {
      const n = Math.max(3, Math.round(sp.ret.ticks * clamp(frac, 0.08, 1)));
      for (let i = 1; i <= n; i++) {
        const tt = t + 0.025 + invEase(i / n) * (dur - 0.03);
        if (!this.canPlay(1)) break;
        this.hit(tt, { src: 'noise', filters: [['bandpass', 3100 + r() * 1300, 4]], peak: (0.07 + r() * 0.06) * m, attack: 0.0003, tau: 0.0022, out });
      }
      this.hit(t + 0.02, { src: 'noise', filters: [['bandpass', sp.ret.slideCutoff, 0.9, sp.ret.slideCutoff * 1.6]], peak: 0.16 * m, attack: 0.01, dur: Math.max(0.05, dur - 0.02), curve: speed, out });
    } else {
      // Selectric: a smooth whirr instead of a ratchet.
      this.hit(t, { src: 'sawtooth', freq: 105, freqTo: 185, glideTau: dur / 3, filters: [['lowpass', 620, 0.8]], peak: 0.07 * m, attack: 0.02, dur, curve: speed, out });
      this.hit(t, { src: 'noise', filters: [['bandpass', 820, 1.2, 1300]], peak: 0.1 * m, attack: 0.02, dur, curve: speed, out });
    }
    // Stop at the margin: a solid, unpitched thud with a metal clack on top.
    const ts = t + dur;
    this.hit(ts, { src: 'noise', filters: [['lowpass', sp.ret.stopHz * 4, 0.5]], peak: 0.7 * m, attack: 0.001, tau: 0.014, out });
    this.hit(ts, { src: 'noise', filters: [['highpass', 1100, 0.6], ['lowpass', 7500, 0.5]], peak: 0.6 * m, attack: 0.0004, tau: 0.003, out });
    if (sp.ret.ticks > 0) this.hit(ts + 0.002, { src: 'noise', filters: [['bandpass', 3400, 3]], peak: 0.3 * m, attack: 0.0004, tau: 0.005, out });
  }

  /** Short carriage glide (tab, click-to-position). */
  glide(machineId, durMs) {
    if (!this.canPlay(4)) return;
    const sp = machineById(machineId).sound;
    const t = this.at(0);
    const dur = durMs / 1000;
    const out = this.buses.carriage;
    this.hit(t, { src: 'noise', filters: [['bandpass', sp.ret.slideCutoff * 1.2, 0.9]], peak: 0.12 * sp.master, attack: 0.008, dur, curve: [0.2, 1, 1, 0.6, 0], out });
    this.hit(t + dur, { src: 'noise', filters: [['lowpass', 1100, 0.8]], peak: 0.28 * sp.master, attack: 0.0008, tau: 0.01, out });
  }

  platen(machineId, steps) {
    const sp = machineById(machineId).sound;
    const t0 = this.at(0);
    const out = this.buses.carriage;
    if (sp.style === 'daisy') {
      if (!this.canPlay(1)) return;
      this.hit(t0, { src: 'step', rate: 0.9, filters: [['bandpass', 1900, 0.7]], peak: 0.15 * sp.master, attack: 0.002, dur: 0.03 * Math.abs(steps) + 0.02, curve: [0.7, 1, 1, 0.4], out });
      return;
    }
    for (let i = 0; i < Math.abs(steps); i++) {
      if (!this.canPlay(2)) break;
      const t = t0 + i * 0.05;
      this.hit(t, { src: 'noise', filters: [['bandpass', 2500 + i * 90, 3]], peak: 0.32 * sp.master, attack: 0.0006, tau: 0.004, out });
      this.hit(t, { src: 'noise', filters: [['bandpass', 3600, 0.6]], peak: 0.04 * sp.master, attack: 0.01, tau: 0.02, out });
    }
  }

  /** Paper feed: the platen-knob ratchet plus paper friction. */
  feed(durMs) {
    if (!this.canPlay(18)) return;
    const t = this.at(0);
    const dur = durMs / 1000;
    const out = this.buses.carriage;
    const r = mulberry32(31);
    const n = 15;
    for (let i = 0; i < n; i++) {
      const tt = t + (i / n) * dur * (0.92 + r() * 0.08);
      this.hit(tt, { src: 'noise', filters: [['bandpass', 2300 + r() * 600, 3.5]], peak: 0.45, attack: 0.0006, tau: 0.004, out });
    }
    this.hit(t, { src: 'noise', filters: [['bandpass', 2600, 0.7, 4200]], peak: 0.07, attack: 0.04, dur, curve: [0.3, 1, 0.8, 1, 0.5, 0], out });
  }

  pageOut() {
    if (!this.canPlay(2)) return;
    const t = this.at(0);
    this.hit(t, { src: 'tear', filters: [['bandpass', 950, 0.9, 3400]], peak: 0.9, attack: 0.005, dur: 0.6, curve: [1, 1, 1, 1, 0.9, 0.6, 0.2, 0], out: this.buses.carriage });
  }

  /** A steam iron on paper: the hiss, and the sole sliding. */
  hiss(durMs = 900) {
    if (!this.canPlay(3)) return;
    const t = this.at(0), d = durMs / 1000;
    const out = this.buses.carriage;
    this.hit(t, { src: 'noise', filters: [['highpass', 3800, 0.7], ['lowpass', 9000, 0.7]], peak: 0.16, attack: 0.04, dur: d, curve: [0.2, 1, 0.8, 0.7, 0.5, 0.2, 0], out });
    this.hit(t, { src: 'noise', filters: [['bandpass', 420, 0.8]], peak: 0.08, attack: 0.05, dur: d, curve: [0.4, 1, 1, 0.8, 0.5, 0], out });
  }

  /** A lighter: the wheel scraping the flint, and the flame catching. */
  flick() {
    if (!this.canPlay(3)) return;
    const t = this.at(0);
    const out = this.buses.carriage;
    this.hit(t, { src: 'rattle', filters: [['bandpass', 3600, 1.4]], peak: 0.22, attack: 0.002, dur: 0.07, curve: [1, 0.7, 0], out });
    this.hit(t + 0.05, { src: 'noise', filters: [['bandpass', 5200, 3]], peak: 0.14, attack: 0.0005, tau: 0.01, out });
    this.hit(t + 0.08, { src: 'noise', filters: [['lowpass', 700, 0.7]], peak: 0.14, attack: 0.02, dur: 0.35, curve: [1, 0.6, 0.4, 0], out });
  }

  /** Paper burning: a soft roar under it all, and crackles. */
  burn(durMs = 4000) {
    if (!this.canPlay(4)) return;
    const t = this.at(0), d = durMs / 1000;
    const out = this.buses.carriage;
    this.hit(t, { src: 'noise', filters: [['lowpass', 900, 0.6]], peak: 0.2, attack: 0.15, dur: d, curve: [0.3, 0.9, 1, 1, 0.9, 0.6, 0.3, 0], out });
    this.hit(t, { src: 'noise', filters: [['bandpass', 1800, 0.7]], peak: 0.05, attack: 0.2, dur: d, curve: [0.2, 0.8, 1, 0.8, 0.5, 0], out });
    // Crackles: the fibres popping, at random.
    let at = 0.15;
    for (let i = 0; i < 26 && at < d; i++) {
      at += 0.05 + Math.random() * 0.22;
      this.hit(t + at, { src: 'noise', filters: [['bandpass', 2200 + Math.random() * 3800, 3]], peak: 0.06 + Math.random() * 0.16, attack: 0.0005, tau: 0.003 + Math.random() * 0.006, out });
    }
  }

  /** A two-hole punch: the lever going down, the paper giving, the clack. */
  punch() {
    if (!this.canPlay(3)) return;
    const t = this.at(0);
    const out = this.buses.carriage;
    this.hit(t, { src: 'crumple', filters: [['highpass', 900, 0.7]], peak: 0.35, attack: 0.002, dur: 0.08, curve: [1, 0.8, 0], out });
    this.hit(t + 0.07, { src: 'noise', filters: [['bandpass', 1300, 2]], peak: 0.5, attack: 0.0005, tau: 0.008, out });
    this.hit(t + 0.07, { src: 'sine', freq: 190, freqTo: 120, glideTau: 0.02, peak: 0.25, attack: 0.001, tau: 0.03, out });
    this.hit(t + 0.2, { src: 'noise', filters: [['bandpass', 2400, 3]], peak: 0.12, attack: 0.0005, tau: 0.006, out });
  }

  /** A filing cabinet drawer running on its rollers, and the stop. */
  drawer(open = true) {
    if (!this.canPlay(3)) return;
    const t = this.at(0);
    const out = this.buses.carriage;
    this.hit(t, { src: 'rattle', filters: [['bandpass', open ? 700 : 600, 0.8]], peak: 0.22, attack: 0.02, dur: 0.32, curve: [0.4, 1, 0.9, 0.6, 0], out });
    this.hit(t, { src: 'noise', filters: [['lowpass', 500, 0.6]], peak: 0.14, attack: 0.02, dur: 0.32, curve: [0.5, 1, 0.8, 0], out });
    this.hit(t + 0.3, { src: 'sine', freq: 150, freqTo: 90, glideTau: 0.02, peak: 0.3, attack: 0.001, tau: 0.04, out });
    this.hit(t + 0.3, { src: 'noise', filters: [['bandpass', 1900, 4]], peak: 0.18, attack: 0.0005, tau: 0.01, out });
  }

  /** A page turned. */
  pageTurn() {
    if (!this.canPlay(2)) return;
    const t = this.at(0);
    this.hit(t, { src: 'tear', filters: [['bandpass', 1500, 0.7, 2600]], peak: 0.35, attack: 0.02, dur: 0.28, curve: [0.3, 1, 0.7, 0.3, 0], out: this.buses.carriage });
  }

  /** Crumpling a sheet into a ball, a toss, and a soft landing in the bin. */
  crumple() {
    if (!this.canPlay(6)) return;
    const t = this.at(0);
    const out = this.buses.carriage;
    this.hit(t, { src: 'crumple', filters: [['highpass', 520, 0.7], ['peaking', 3200, 1, 0]], peak: 0.95, attack: 0.004, dur: 0.75, curve: [1, 1, 1, 1, 1, 1, 0.8, 0], out });
    this.hit(t, { src: 'crumple', filters: [['bandpass', 1400, 0.8]], peak: 0.4, attack: 0.004, dur: 0.75, curve: [1, 1, 1, 0.9, 0.7, 0.4, 0], out });
    this.hit(t + 0.62, { src: 'noise', filters: [['bandpass', 700, 1.1, 1500]], peak: 0.06, attack: 0.03, dur: 0.22, curve: [0.2, 1, 0.6, 0], out });
    this.hit(t + 0.86, { src: 'noise', filters: [['lowpass', 380, 0.5]], peak: 0.3, attack: 0.002, tau: 0.012, out });
    this.hit(t + 0.86, { src: 'noise', filters: [['lowpass', 1600, 0.8]], peak: 0.16, attack: 0.001, tau: 0.02, out });
  }

  jam(machineId) {
    if (!this.canPlay(14)) return;
    const sp = machineById(machineId).sound;
    const t = this.at(0);
    const out = this.buses.keys;
    for (const dt of [0, 0.018]) {
      sp.strike.partials.forEach((f, i) => this.hit(t + dt, { src: 'noise', filters: [['bandpass', f * 1.8, 6]], peak: 0.6 / (i + 1), attack: 0.0004, tau: 0.012, out }));
      this.hit(t + dt, { src: 'noise', filters: [['highpass', 3600, 0.7]], peak: 0.45, attack: 0.0003, tau: 0.002, out });
    }
    for (let i = 0; i < 8; i++) {
      this.hit(t + 0.04 + i * 0.018 + (i % 2) * 0.004, { src: 'noise', filters: [['bandpass', 3000 + (i % 3) * 700, 6]], peak: 0.18 * (1 - i / 9), attack: 0.0004, tau: 0.003, out });
    }
  }

  unjam(machineId) {
    if (!this.canPlay(3)) return;
    const t = this.at(0);
    const out = this.buses.keys;
    this.hit(t, { src: 'noise', filters: [['bandpass', 2800, 5]], peak: 0.2, attack: 0.0004, tau: 0.004, out });
    this.hit(t + 0.03, { src: 'noise', filters: [['bandpass', 2200, 5]], peak: 0.15, attack: 0.0004, tau: 0.005, out });
    void machineId;
  }

  /** Dull, muted thunk with no high end (blocked key, margin lock). */
  blocked() {
    if (!this.canPlay(2)) return;
    const t = this.at(0);
    const out = this.buses.keys;
    this.hit(t, { src: 'noise', filters: [['lowpass', 450, 0.5]], peak: 2.6, attack: 0.001, tau: 0.012, out });
    this.hit(t, { src: 'noise', filters: [['bandpass', 900, 0.8]], peak: 0.8, attack: 0.001, tau: 0.006, out });
  }

  lever() {
    if (!this.canPlay(2)) return;
    const t = this.at(0);
    const out = this.buses.carriage;
    this.hit(t, { src: 'noise', filters: [['bandpass', 2500, 2]], peak: 0.25, attack: 0.0005, tau: 0.004, out });
    this.hit(t, { src: 'noise', filters: [['lowpass', 500, 0.5]], peak: 0.12, attack: 0.001, tau: 0.006, out });
  }

  fluid() {
    if (!this.canPlay(3)) return;
    const t = this.at(0);
    const out = this.buses.keys;
    this.hit(t, { src: 'noise', filters: [['bandpass', 3800, 1.2]], peak: 0.09, attack: 0.03, dur: 0.22, curve: [0.4, 1, 0.7, 1, 0.3, 0], out });
    this.hit(t + 0.24, { src: 'noise', filters: [['bandpass', 3300, 1.4]], peak: 0.045, attack: 0.02, dur: 0.16, curve: [1, 0.8, 0.2, 0], out });
  }

  liftoff(machineId, seed) {
    this.strike(machineId, seed, 0, 0);
    if (!this.canPlay(1)) return;
    this.hit(this.at(40), { src: 'noise', filters: [['bandpass', 5200, 1]], peak: 0.05, attack: 0.005, dur: 0.08, curve: [1, 0.6, 0], out: this.buses.keys });
  }

  /** Piezo beeper on electronics: the margin warning and refusals. Deliberately a pure tone. */
  beep(machineId, count = 1) {
    if (!this.canPlay(count)) return;
    const sp = machineById(machineId).sound;
    const f = sp.bell.beep ? sp.bell.baseHz : 2900;
    const t = this.at(0);
    for (let i = 0; i < count; i++) {
      this.hit(t + i * 0.13, { src: 'square', freq: f, filters: [['lowpass', 6500, 0.7]], peak: 0.045 * (sp.master || 0.8), attack: 0.002, dur: 0.085, curve: [1, 1, 1, 1, 0.8], out: this.buses.bell });
    }
  }

  /** An electronic keyboard key: a small, soft membrane click (typing into line memory). */
  keyClick(machineId, soft = false) {
    if (!this.canPlay(2)) return;
    const sp = machineById(machineId).sound;
    const r = this.rng(Math.floor(performance.now()) & 0xffff);
    const t = this.at(0, r);
    const g = (soft ? 0.7 : 1) * (sp.master || 0.8) * dbToGain((r() - 0.5) * 3);
    this.hit(t, { src: 'noise', filters: [['bandpass', 1900 * (1 + (r() - 0.5) * 0.1), 1]], peak: 0.2 * g, attack: 0.0006, tau: 0.002, out: this.buses.keys });
    this.hit(t, { src: 'noise', filters: [['lowpass', 650, 0.5]], peak: 0.12 * g, attack: 0.001, tau: 0.004, out: this.buses.keys });
    this.hit(t + 0.03 + r() * 0.01, { src: 'noise', filters: [['bandpass', 2600, 1.2]], peak: 0.06 * g, attack: 0.0005, tau: 0.0015, out: this.buses.keys });
  }

  /** Hammond: swapping the type shuttle — a lever, the shuttle seating, a latch. */
  shuttle(machineId) {
    if (!this.canPlay(4)) return;
    const m = machineById(machineId).sound.master;
    const t = this.at(0);
    const out = this.buses.carriage;
    this.hit(t, { src: 'noise', filters: [['bandpass', 1800, 1.2]], peak: 0.35 * m, attack: 0.0005, tau: 0.003, out });
    this.hit(t + 0.04, { src: 'noise', filters: [['lowpass', 500, 0.5]], peak: 0.45 * m, attack: 0.002, tau: 0.01, out });
    this.hit(t + 0.045, { src: 'rattle', filters: [['bandpass', 1500, 0.7]], peak: 0.15 * m, attack: 0.002, tau: 0.02, out });
    this.hit(t + 0.058, { src: 'noise', filters: [['highpass', 2500, 0.7]], peak: 0.2 * m, attack: 0.0004, tau: 0.0015, out });
  }

  /** A worn line-space pawl skipping a tooth. */
  slip(durMs = 300) {
    if (!this.canPlay(3)) return;
    const t = this.at(Math.min(60, durMs * 0.2));
    const out = this.buses.carriage;
    this.hit(t, { src: 'noise', filters: [['bandpass', 3500, 3]], peak: 0.25, attack: 0.0004, tau: 0.002, out });
    this.hit(t + 0.014, { src: 'noise', filters: [['bandpass', 2800, 3]], peak: 0.2, attack: 0.0004, tau: 0.0025, out });
    this.hit(t + 0.004, { src: 'noise', filters: [['bandpass', 1900, 1]], peak: 0.05, attack: 0.004, dur: 0.05, curve: [0.5, 1, 0.4, 0], out });
  }

  // ── things on the desk ───────────────────────────────────────────────

  /** A mug set down: a soft thud and the tick of the glaze. */
  cup(strength = 1) {
    if (!this.canPlay(3)) return;
    const t = this.at(0);
    const out = this.buses.carriage;
    this.hit(t, { src: 'sine', freq: 140, freqTo: 95, glideTau: 0.03, peak: 0.32 * strength, attack: 0.002, tau: 0.035, out });
    this.hit(t, { src: 'noise', filters: [['lowpass', 700, 0.7]], peak: 0.16 * strength, attack: 0.001, tau: 0.012, out });
    this.hit(t + 0.004, { src: 'noise', filters: [['bandpass', 3300, 6]], peak: 0.2 * strength, attack: 0.0003, tau: 0.006, out });
  }

  /** A rubber stamp pressed onto paper on a desk: a thump and the slap of the rubber. */
  stamp() {
    if (!this.canPlay(3)) return;
    const t = this.at(0);
    const out = this.buses.carriage;
    this.hit(t, { src: 'sine', freq: 115, freqTo: 70, glideTau: 0.03, peak: 0.36, attack: 0.0015, tau: 0.03, out });
    this.hit(t, { src: 'noise', filters: [['lowpass', 900, 0.7]], peak: 0.24, attack: 0.001, tau: 0.014, out });
    this.hit(t + 0.003, { src: 'noise', filters: [['bandpass', 1800, 1.5]], peak: 0.1, attack: 0.0006, tau: 0.008, out });
  }

  /** A strip of tape torn off the roll. */
  tape() {
    if (!this.canPlay(2)) return;
    const t = this.at(0);
    const out = this.buses.carriage;
    this.hit(t, { src: 'tear', rate: 1.9, filters: [['highpass', 1400, 0.7]], peak: 0.2, attack: 0.004, dur: 0.17, curve: [0.5, 1, 0.85, 0.5, 0], out });
    this.hit(t + 0.17, { src: 'noise', filters: [['lowpass', 700, 0.7]], peak: 0.08, attack: 0.001, tau: 0.01, out });
  }

  /** A pencil or nib on paper: a scratch that follows how fast you move. */
  scribble(tool) {
    if (!this.ready || this.voices + 2 > MAX_VOICES) return null;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    src.playbackRate.value = tool === 'pen' ? 0.8 : tool === 'marker' ? 0.6 : tool === 'eraser' ? 0.45 : tool === 'brush' ? 1.3 : tool === 'side' ? 0.7 : 1;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = tool === 'pen' ? 2400 : tool === 'marker' ? 1700 : tool === 'eraser' ? 1100 : tool === 'brush' ? 5200 : tool === 'side' ? 2600 : 4200;
    bp.Q.value = tool === 'pen' ? 1.2 : tool === 'marker' ? 2.2 : tool === 'eraser' ? 0.6 : tool === 'brush' ? 0.7 : tool === 'side' ? 0.5 : 0.8;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(bp); bp.connect(hp); hp.connect(g); g.connect(this.buses.keys);
    src.start();
    this.voices++;
    const peak = tool === 'pen' ? 0.05 : tool === 'marker' ? 0.12 : tool === 'eraser' ? 0.16 : tool === 'brush' ? 0.11 : tool === 'side' ? 0.13 : 0.09;
    let done = false;
    return {
      move: (speed) => {
        if (done) return;
        const v = Math.min(1, speed / 1.2);
        g.gain.setTargetAtTime(peak * v * (0.8 + Math.random() * 0.4), ctx.currentTime, 0.015);
      },
      end: () => {
        if (done) return;
        done = true;
        g.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
        setTimeout(() => { try { src.stop(); src.disconnect(); g.disconnect(); } catch { /* */ } this.voices--; }, 200);
      },
    };
  }

  // ── Selectric motor hum ──────────────────────────────────────────────

  humOn(machineId) {
    const sp = machineById(machineId).sound;
    if (!sp.hum || !this.ready) { this.humOff(); return; }
    this.activity();
    if (this.hum) { this.hum.g.gain.setTargetAtTime(sp.hum.gain, this.ctx.currentTime, 0.3); return; }
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(this.buses.ambience);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 720;
    lp.connect(g);
    const nodes = [];
    [[1, 0.5], [2, 0.36], [3, 0.18], [4, 0.08], [5, 0.04]].forEach(([h, a]) => {
      const o = ctx.createOscillator();
      o.frequency.value = sp.hum.hz * h * (1 + (h === 2 ? 0.0015 : 0));
      const og = ctx.createGain();
      og.gain.value = a;
      o.connect(og); og.connect(lp);
      o.start();
      nodes.push(o);
    });
    const fan = ctx.createBufferSource();
    fan.buffer = this.noiseBuf; fan.loop = true;
    const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 900;
    const fg = ctx.createGain(); fg.gain.value = 0.35;
    fan.connect(fl); fl.connect(fg); fg.connect(g);
    fan.start();
    nodes.push(fan);
    g.gain.setTargetAtTime(sp.hum.gain, ctx.currentTime, 0.3);
    this.hum = { g, nodes, target: sp.hum.gain, idle: false };
  }

  humOff() {
    if (!this.hum || !this.ctx) return;
    const h = this.hum;
    this.hum = null;
    h.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
    setTimeout(() => { h.nodes.forEach((n) => { try { n.stop(); } catch { /* */ } }); h.g.disconnect(); }, 1500);
  }

  /** Called on every keystroke: wakes the motor and re-arms the 2-minute idle timer. */
  activity() {
    this.lastActivity = performance.now();
    if (this.hum && this.hum.idle) {
      this.hum.idle = false;
      this.hum.g.gain.setTargetAtTime(this.hum.target, this.ctx.currentTime, 0.2);
    }
    clearTimeout(this.humTimer);
    this.humTimer = setTimeout(() => {
      if (this.hum) { this.hum.idle = true; this.hum.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.8); }
    }, 120000);
  }
}
