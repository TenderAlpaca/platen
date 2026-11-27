// Statistics: words, characters, sheets, session time, WPM, corrections, ribbon.

import { docText, countWords, livePages } from '../model.js';

export class Stats {
  constructor(app) {
    this.app = app;
    this.sessionStart = Date.now();
    this.strikes = [];
    this.peak = 0;
  }

  resetSession() { this.sessionStart = Date.now(); this.strikes = []; this.peak = 0; }

  onStrike() {
    const now = performance.now();
    this.strikes.push(now);
    while (this.strikes.length && now - this.strikes[0] > 60000) this.strikes.shift();
    const w = this.wpm();
    if (this.strikes.length >= 15 && w > this.peak) this.peak = w;
  }

  /** Words per minute over the last minute of typing (5 characters per word). */
  wpm() {
    const now = performance.now();
    const recent = this.strikes.filter((t) => now - t < 60000);
    if (recent.length < 2) return 0;
    const span = Math.max(10000, now - recent[0]);
    return Math.round((recent.length / 5) / (span / 60000));
  }

  snapshot() {
    const S = this.app.replay.open ? this.app.replay.liveDeriv.state : this.app.state;
    const text = docText(S);
    return {
      words: countWords(text),
      chars: text.replace(/\s/g, '').length,
      sheets: livePages(S).length,
      session: Date.now() - this.sessionStart,
      wpm: this.wpm(),
      peak: this.peak,
      corrections: S.stats.corrections,
      jams: S.stats.jams,
      ribbon: Math.round((S.ink[S.m] ?? 1) * 100),
    };
  }
}
