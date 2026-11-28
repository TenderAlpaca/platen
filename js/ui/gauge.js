// The typist's line gauge: a strip of clear plastic laid on the sheet just under the
// typing line, marked in the machine's own pitch (pica is 10 to the inch, elite 12) from
// the paper's left edge, with the margins in red and the tab stops; and a second strip
// down the left edge counting lines, six to the inch. It lives inside the sheet as an SVG
// in page points, so it moves and zooms with the paper. It isn't part of the document.

import { pitchOf, leftX, rightCol, baselineY, leftCol, LINE_PT, MM } from '../model.js';

const NS = 'http://www.w3.org/2000/svg';
const PLASTIC = 'rgba(222,236,242,0.3)';
const EDGE = 'rgba(70,100,116,0.5)';
const TICK = 'rgba(38,44,52,0.78)';
const RED = '#c43a1e';
const H = 13;   // strip height, pt
const VW = 12;  // left strip width, pt

function node(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.append(n);
  return n;
}

export class LineGauge {
  constructor(app) {
    this.app = app;
    this.on = false;
    this.key = '';
    this.svg = node('svg', { class: 'gauge', 'aria-hidden': 'true', preserveAspectRatio: 'none' });
    this.svg.style.display = 'none';
    document.querySelector('#sheet').append(this.svg);
  }

  toggle(v = !this.on) {
    this.on = v;
    this.key = '';
    this.update();
    this.app.toolrail?.sync();
  }

  update() {
    const app = this.app, S = app.state;
    const show = this.on && S && S.page >= 0 && app.viewPage === S.page && !app.viewCarbon && !app.replay?.open;
    this.svg.style.display = show ? '' : 'none';
    if (!show) return;
    const pg = S.pages[S.page];
    const p = pitchOf(S);
    const key = [pg.idx, pg.w, pg.h, p, leftX(S), rightCol(S), S.cfg.tabs.join(','), S.cfg.margins.t, S.cfg.margins.b].join('|');
    if (key !== this.key) { this.key = key; this.build(S, pg, p); }
    const y = baselineY(S);
    this.h.setAttribute('transform', `translate(0 ${(y + 3.4).toFixed(2)})`);
    this.cur.setAttribute('transform', `translate(${(S.x + p / 2).toFixed(2)} 0)`);
    this.vcur.setAttribute('transform', `translate(0 ${y.toFixed(2)})`);
  }

  build(S, pg, p) {
    const svg = this.svg;
    svg.replaceChildren();
    svg.setAttribute('viewBox', `0 0 ${pg.w} ${pg.h}`);
    const font = { 'font-family': '"Courier Prime", monospace', 'font-weight': '700', fill: TICK };

    // Across the page, under the typing line.
    const h = (this.h = node('g', {}, svg));
    node('rect', { x: 0.4, y: 0, width: pg.w - 0.8, height: H, rx: 1.2, fill: PLASTIC, stroke: EDGE, 'stroke-width': 0.35 }, h);
    node('line', { x1: 1.5, y1: 0.45, x2: pg.w - 1.5, y2: 0.45, stroke: 'rgba(255,255,255,0.7)', 'stroke-width': 0.3 }, h);
    let d = '';
    const cols = Math.floor(pg.w / p);
    for (let c = 0; c <= cols; c++) {
      const x = c * p, len = c % 10 === 0 ? 5 : c % 5 === 0 ? 3.4 : 2;
      d += `M${x.toFixed(2)} ${H}v-${len}`;
      if (c % 10 === 0 && c) node('text', { x: x.toFixed(2), y: H - 6.4, 'font-size': 4.4, 'text-anchor': 'middle', ...font }, h).textContent = String(c);
    }
    node('path', { d, stroke: TICK, 'stroke-width': 0.28, fill: 'none' }, h);
    // Tab stops: small marks along the bottom edge.
    const lc = leftCol(S), rc = rightCol(S);
    for (const t of S.cfg.tabs) {
      const c = lc + t;
      if (c <= lc || c >= rc) continue;
      node('rect', { x: (c * p - 0.7).toFixed(2), y: H - 1.4, width: 1.4, height: 1.4, fill: 'rgba(38,44,52,0.55)' }, h);
    }
    // Margins: red stops pointing down at the strip.
    const stop = (x) => node('path', { d: `M${(x - 1.8).toFixed(2)} -2.2h3.6l-1.8 2.6z`, fill: RED }, h);
    stop(leftX(S));
    stop(rc * p + p);
    // The printing point.
    this.cur = node('g', {}, h);
    node('line', { x1: 0, y1: 0, x2: 0, y2: H, stroke: RED, 'stroke-width': 0.35 }, this.cur);
    node('path', { d: 'M-1.3 0h2.6l-1.3 1.8z', fill: RED }, this.cur);

    // Down the left edge: lines from the top of the paper.
    const v = node('g', {}, svg);
    node('rect', { x: 0, y: 0.4, width: VW, height: pg.h - 0.8, rx: 1.2, fill: PLASTIC, stroke: EDGE, 'stroke-width': 0.35 }, v);
    d = '';
    const lines = Math.floor(pg.h / (LINE_PT / 2));
    for (let i = 1; i <= lines; i++) {
      const y = (i * LINE_PT) / 2, full = i % 2 === 0, n = i / 2;
      const len = full ? (n % 5 === 0 ? 5 : 3.4) : 1.8;
      d += `M${VW} ${y.toFixed(2)}h-${len}`;
      if (full && n % 5 === 0) node('text', { x: 1.2, y: (y + 1.5).toFixed(2), 'font-size': 4.2, ...font }, v).textContent = String(n);
    }
    node('path', { d, stroke: TICK, 'stroke-width': 0.28, fill: 'none' }, v);
    const vstop = (y) => node('path', { d: `M${VW + 2.2} ${(y - 1.8).toFixed(2)}v3.6l-2.6-1.8z`, fill: RED }, v);
    vstop(S.cfg.margins.t * MM);
    vstop(pg.h - S.cfg.margins.b * MM);
    this.vcur = node('g', {}, v);
    node('line', { x1: 0, y1: 0, x2: VW, y2: 0, stroke: RED, 'stroke-width': 0.35 }, this.vcur);
  }
}
