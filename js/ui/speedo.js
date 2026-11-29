// The speed gauge: a little instrument you stand on the desk, like a 1930s
// dashboard dial. The needle swings to your typing speed in words a minute
// (five strokes to a word) and settles back when you stop; a thin red telltale
// stays at your best; the odometer counts the words typed. The stem on the
// rim resets both, like a trip meter. Drag it anywhere; it remembers where.
// The small gold mark at 147 is Albert Tangora's hour record on a manual, 1923.

import { el, clamp } from '../util.js';

const MAX = 160;           // top of the scale
const A0 = -135, A1 = 135; // the sweep in degrees, clockwise from the top: 0 lower left, 160 lower right
const TAU = 3.5;           // seconds: how quickly the reading follows you
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.append(n);
  return n;
};
const angleOf = (wpm) => A0 + (clamp(wpm, 0, MAX) / MAX) * (A1 - A0);
const pt = (deg, r) => { const a = ((deg - 90) * Math.PI) / 180; return [100 + Math.cos(a) * r, 100 + Math.sin(a) * r]; };

export class Speedo {
  constructor(app) {
    this.app = app;
    this.on = false;
    this.rate = 0;       // strokes per second, smoothed
    this.lastKey = 0;
    this.x = 0; this.v = 0; // needle, in wpm, with its velocity
    this.best = 0;
    this.strokes = 0;
    this.raf = 0;
    this.build();
  }

  get prefs() {
    const p = this.app.prefs;
    if (!p.speedo) p.speedo = { on: false, best: 0, strokes: 0 };
    return p.speedo;
  }

  build() {
    const root = (this.el = el('div', { id: 'speedo', hidden: true, role: 'img', 'aria-label': 'Speed gauge' }));
    const s = (this.svg = svg('svg', { viewBox: '0 0 200 200', 'aria-hidden': 'true' }));
    const defs = svg('defs', {}, s);
    const grad = (id, stops, attrs) => { const g = svg(attrs.r ? 'radialGradient' : 'linearGradient', { id, ...attrs }, defs); stops.forEach(([o, c]) => svg('stop', { offset: o, 'stop-color': c }, g)); };
    grad('sp-bezel', [[0, '#f4f1ea'], [0.35, '#8f8a83'], [0.55, '#e9e6df'], [1, '#5b5650']], { x1: 0, y1: 0, x2: 1, y2: 1 });
    grad('sp-face', [[0, '#f6efdf'], [0.75, '#ebe1cb'], [1, '#cdbf9f']], { cx: 0.45, cy: 0.4, r: 0.65 });
    grad('sp-hub', [[0, '#f2f0ec'], [0.6, '#8d8983'], [1, '#3d3a36']], { cx: 0.35, cy: 0.35, r: 0.7 });
    grad('sp-glass', [[0, 'rgba(255,255,255,0.38)'], [0.45, 'rgba(255,255,255,0.05)'], [1, 'rgba(255,255,255,0)']], { x1: 0.2, y1: 0, x2: 0.6, y2: 0.8 });
    // Bezel and face.
    svg('circle', { cx: 100, cy: 100, r: 98, fill: 'url(#sp-bezel)' }, s);
    svg('circle', { cx: 100, cy: 100, r: 90, fill: '#2a2622' }, s);
    svg('circle', { cx: 100, cy: 100, r: 88, fill: 'url(#sp-face)' }, s);
    // The championship end of the scale, in red.
    const arc = (r, a, b) => { const [x0, y0] = pt(a, r), [x1, y1] = pt(b, r); return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`; };
    svg('path', { d: arc(76, angleOf(120), angleOf(MAX)), stroke: '#b8341f', 'stroke-width': 5, fill: 'none', opacity: 0.85 }, s);
    // Ticks and numerals.
    let d = '';
    for (let w = 0; w <= MAX; w += 5) {
      const a = angleOf(w), major = w % 20 === 0, mid = w % 10 === 0;
      const [x0, y0] = pt(a, 82), [x1, y1] = pt(a, major ? 70 : mid ? 74 : 77);
      d += `M${x0.toFixed(2)} ${y0.toFixed(2)}L${x1.toFixed(2)} ${y1.toFixed(2)}`;
      if (major) {
        const [tx, ty] = pt(a, 58);
        svg('text', { x: tx.toFixed(1), y: (ty + 4.6).toFixed(1), 'text-anchor': 'middle', class: 'sp-num' }, s).textContent = String(w);
      }
    }
    svg('path', { d, stroke: '#2a2622', 'stroke-width': 1.6, 'stroke-linecap': 'round' }, s);
    // Tangora, 1923: 147 net over an hour on a manual.
    const [gx, gy] = pt(angleOf(147), 86);
    const gm = svg('circle', { cx: gx.toFixed(2), cy: gy.toFixed(2), r: 2.6, fill: '#b9912f', stroke: '#6e5517', 'stroke-width': 0.6 }, s);
    svg('title', {}, gm).textContent = 'Albert Tangora, 147 words a minute for an hour on a manual, 1923';
    // The reading in figures, under the scale, and the label beneath it.
    this.figure = svg('text', { x: 100, y: 78, 'text-anchor': 'middle', class: 'sp-figure' }, s);
    this.figure.textContent = '0';
    svg('text', { x: 100, y: 87, 'text-anchor': 'middle', class: 'sp-label' }, s).textContent = 'WORDS A MINUTE';
    // Odometer: words typed (five strokes each), on rolling drums.
    const ow = 58, oh = 15, ox = 100 - ow / 2, oy = 124;
    svg('rect', { x: ox - 2, y: oy - 2, width: ow + 4, height: oh + 4, rx: 2.5, fill: '#5f574d' }, s);
    svg('rect', { x: ox, y: oy, width: ow, height: oh, rx: 1.5, fill: '#141210' }, s);
    const clipId = `sp-odo-${Math.random().toString(36).slice(2, 7)}`;
    const cp = svg('clipPath', { id: clipId }, defs);
    svg('rect', { x: ox, y: oy, width: ow, height: oh }, cp);
    const drums = svg('g', { 'clip-path': `url(#${clipId})` }, s);
    this.drums = [];
    const n = 5, cw = ow / n;
    for (let i = 0; i < n; i++) {
      const g = svg('g', { class: 'sp-drum' }, drums);
      if (i === n - 1) svg('rect', { x: ox + i * cw, y: oy - 200, width: cw, height: 400, fill: '#ece6d6' }, g);
      for (let k = 0; k <= 10; k++) {
        svg('text', { x: (ox + i * cw + cw / 2).toFixed(2), y: (oy + 11.6 + k * oh).toFixed(2), 'text-anchor': 'middle', class: i === n - 1 ? 'sp-odo last' : 'sp-odo' }, g).textContent = String(k % 10);
      }
      if (i) svg('line', { x1: ox + i * cw, y1: oy, x2: ox + i * cw, y2: oy + oh, stroke: '#000', 'stroke-width': 0.6 }, drums);
      this.drums.push({ g, oh });
    }
    svg('rect', { x: ox, y: oy, width: ow, height: oh, rx: 1.5, fill: 'url(#sp-glass)', opacity: 0.5 }, s);
    svg('text', { x: 100, y: oy + oh + 9, 'text-anchor': 'middle', class: 'sp-label' }, s).textContent = 'WORDS TYPED';
    // The best so far, in the telltale's red.
    this.bestFig = svg('text', { x: 100, y: oy + oh + 25, 'text-anchor': 'middle', class: 'sp-best' }, s);
    svg('tspan', { class: 'sp-best-k' }, this.bestFig).textContent = 'BEST';
    this.bestNum = svg('tspan', { class: 'sp-best-n', dx: 3 }, this.bestFig);
    // Needles: the red telltale under the black one.
    this.tell = svg('g', {}, s);
    svg('path', { d: 'M99.3 104 L99.6 30 L100.4 30 L100.7 104 Z', fill: '#c0301c' }, this.tell);
    this.needle = svg('g', {}, s);
    svg('path', { d: 'M97.6 112 L99.2 28 L100.8 28 L102.4 112 Z', fill: '#1c1a18' }, this.needle);
    svg('path', { d: 'M99.2 28 L100.8 28 L100.6 40 L99.4 40 Z', fill: '#d8442a' }, this.needle);
    svg('circle', { cx: 100, cy: 100, r: 8.5, fill: 'url(#sp-hub)' }, s);
    // Glass.
    svg('path', { d: 'M28 78 A74 74 0 0 1 150 38 A90 90 0 0 0 28 78 Z', fill: 'url(#sp-glass)' }, s);
    svg('circle', { cx: 100, cy: 100, r: 88, fill: 'none', stroke: 'rgba(0,0,0,0.35)', 'stroke-width': 1.2 }, s);
    this.readout = el('span', { class: 'sr', 'aria-live': 'off' });
    this.stem = el('button', { class: 'speedo-stem', type: 'button', title: 'Reset the best speed and the word count', 'aria-label': 'Reset the best speed and the word count' });
    this.stem.addEventListener('click', (e) => { e.stopPropagation(); this.reset(); });
    root.append(s, this.stem, this.readout);
    document.querySelector('#ui').append(root);
    this.drag();
  }

  /** Pick it up and put it somewhere else on the desk. */
  drag() {
    let d = null;
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target === this.stem) return;
      const r = this.el.getBoundingClientRect();
      d = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top };
      this.el.setPointerCapture(e.pointerId);
      this.el.classList.add('lifted');
      e.preventDefault();
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!d || e.pointerId !== d.id) return;
      this.place(e.clientX - d.dx, e.clientY - d.dy);
    });
    const drop = (e) => {
      if (!d || e.pointerId !== d.id) return;
      d = null;
      this.el.classList.remove('lifted');
      const r = this.el.getBoundingClientRect();
      this.prefs.x = Math.round(r.left); this.prefs.y = Math.round(r.top);
      this.app.savePrefs();
      this.app.audio.cup?.(0.25);
      this.app.input.focus();
    };
    this.el.addEventListener('pointerup', drop);
    this.el.addEventListener('pointercancel', drop);
    addEventListener('resize', () => { if (this.on) this.place(this.prefs.x, this.prefs.y); });
  }

  place(x, y) {
    const r = this.el.getBoundingClientRect();
    const w = r.width || 170, h = r.height || 170;
    if (x == null || y == null) {
      // First time out: bottom right, clear of the rail and the zoom bar.
      x = innerWidth - w - 76; y = innerHeight - h - 70;
    }
    x = clamp(x, 6, innerWidth - w - 6); y = clamp(y, 56, innerHeight - h - 6);
    this.el.style.transform = `translate(${x}px, ${y}px)`;
  }

  init() {
    const P = this.prefs;
    this.best = P.best || 0;
    this.strokes = P.strokes || 0;
    this.show(!!P.on, false);
  }

  show(on, fromUser = true) {
    this.on = on;
    this.el.hidden = !on;
    if (on) { this.place(this.prefs.x, this.prefs.y); this.render(true); this.tick(); }
    if (fromUser) {
      this.prefs.on = on;
      this.app.savePrefs();
      this.app.ui.hint(on ? 'Speed gauge on the desk: drag it where you like; the stem resets it' : 'Speed gauge put away', 'speedo', 2400);
    }
    this.app.toolrail?.sync();
  }

  toggle() { this.show(!this.on); }

  /** A stroke landed: a letter, a space, a return or a tab. */
  key() {
    const now = performance.now() / 1000;
    this.decay(now);
    this.rate += 1 / TAU;
    this.strokes++;
    if (this.on) this.tick();
  }

  decay(now) {
    if (this.lastKey) this.rate *= Math.exp(-(now - this.lastKey) / TAU);
    this.lastKey = now;
  }

  /** The reading right now: strokes a second, five to a word. */
  wpm() {
    const now = performance.now() / 1000;
    const r = this.lastKey ? this.rate * Math.exp(-(now - this.lastKey) / TAU) : 0;
    return (r * 60) / 5;
  }

  reset() {
    this.best = 0;
    this.strokes = 0;
    this.prefs.best = 0; this.prefs.strokes = 0;
    this.app.savePrefs();
    this.stem.classList.remove('pressed'); void this.stem.offsetWidth; this.stem.classList.add('pressed');
    this.app.audio.lever?.();
    this.render(true);
    this.app.input.focus();
  }

  tick() {
    if (this.raf || !this.on) return;
    let last = performance.now();
    const loop = (t) => {
      this.raf = 0;
      if (!this.on) return;
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const target = this.wpm();
      // A damped spring, a touch springy, like a real needle.
      this.v += ((target - this.x) * 38 - this.v * 9.5) * dt;
      this.x += this.v * dt;
      if (this.x < 0) { this.x = 0; this.v = 0; }
      if (target > this.best && target > 8 && this.strokes > 20) this.best = target;
      this.render(false);
      if (Math.abs(this.v) > 0.05 || Math.abs(target - this.x) > 0.05 || target > 0.2) this.raf = requestAnimationFrame(loop);
      else this.save();
    };
    this.raf = requestAnimationFrame(loop);
  }

  save() {
    const P = this.prefs;
    if (P.best === Math.round(this.best) && P.strokes === this.strokes) return;
    P.best = Math.round(this.best); P.strokes = this.strokes;
    this.app.savePrefs();
  }

  render(instant) {
    this.needle.setAttribute('transform', `rotate(${angleOf(this.x).toFixed(2)} 100 100)`);
    this.tell.setAttribute('transform', `rotate(${angleOf(this.best).toFixed(2)} 100 100)`);
    // The drums roll: the last one a fifth of a turn per stroke; each one to its left
    // turns only while the one to its right is rolling over from nine to nought.
    const words = Math.floor(this.strokes / 5) % 100000;
    let roll = (this.strokes % 5) / 5;
    for (let i = this.drums.length - 1; i >= 0; i--) {
      const digit = Math.floor(words / 10 ** (this.drums.length - 1 - i)) % 10;
      const pos = digit + roll;
      roll = digit === 9 ? roll : 0;
      const dr = this.drums[i];
      // Ease forwards; snap when a drum comes back round to nought.
      dr.g.style.transition = instant || dr.pos == null || pos < dr.pos ? 'none' : 'transform .14s ease-out';
      if (dr.pos !== pos) dr.g.style.transform = `translateY(${(-pos * dr.oh).toFixed(2)}px)`;
      dr.pos = pos;
    }
    const fig = String(Math.max(0, Math.round(this.x)));
    if (this.figure.textContent !== fig) this.figure.textContent = fig;
    const best = this.best >= 1 ? String(Math.round(this.best)) : '';
    if (this.bestNum.textContent !== best) { this.bestNum.textContent = best; this.bestFig.style.visibility = best ? '' : 'hidden'; }
    this.readout.textContent = `${Math.round(this.x)} words a minute, best ${Math.round(this.best)}, ${words} words typed`;
    this.el.setAttribute('aria-label', `Speed gauge: ${Math.round(this.wpm())} words a minute, best ${Math.round(this.best)}`);
  }
}
