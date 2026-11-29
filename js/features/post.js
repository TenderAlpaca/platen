// Getting the letter off the desk the way a typist would.
//
// Ditto copies: a spirit duplicator prints straight off the typed master in purple
// aniline dye. Only what was typed transfers (no coffee, no pencil); every copy is a
// little fainter than the one before, a little fuzzy, with streaks along the drum.
//
// The envelope: fold the sheet in three, slide it in, seal it. The address is typed
// on the machine in use, there's a postage stamp and a postmark with today's date.

import { el, makeCanvas, mulberry32, hash32, clamp, debounce, randomSeed } from '../util.js';
import { PageSurface } from '../render/page.js';
import { paintPaper } from '../render/paper.js';
import { pitchOf, cpiOf, livePages } from '../model.js';
import { machineById } from '../profiles.js';

const DITTO = '#5a3a9e';
const DITTO_DPI = 200 / 72;
const PNG_DPI = 300 / 72;
const MAX_COPIES = 30;
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
// Envelopes a folded sheet goes into: DL for A4, No. 10 for US Letter (points).
const ENVELOPES = { A4: { w: 623.6, h: 311.8, name: 'DL' }, Letter: { w: 684, h: 297, name: 'No. 10' } };

/** How strong copy n comes out (the master gives out after a hundred or so). */
export function dittoStrength(n) { return clamp(0.96 * Math.exp(-(n - 1) / 70), 0.2, 0.96); }

export class Post {
  constructor(app) {
    this.app = app;
  }

  get prefs() {
    const p = this.app.prefs;
    if (!p.envelope) p.envelope = { to: '', from: '', town: '' };
    return p.envelope;
  }

  /** The sheet on show (a browsed sheet if that's what you're looking at), never a carbon. */
  sheet() {
    const app = this.app, S = app.state;
    return S.pages[app.viewPage] || S.pages[S.page];
  }

  // ── ditto ────────────────────────────────────────────────────────────

  /** What the master carries: the typed letters, with corrected ones scraped off. Transparent. */
  async master(pg, scale) {
    const ink = this.app.ink;
    const W = Math.ceil(pg.w * scale), H = Math.ceil(pg.h * scale);
    const c = makeCanvas(W, H);
    const g = c.getContext('2d');
    g.setTransform(scale, 0, 0, scale, 0, 0);
    const scrape = (x0, x1, y) => {
      g.save();
      g.globalCompositeOperation = 'destination-out';
      g.fillRect(x0 - 0.4, y - 11, x1 - x0 + 0.8, 14.5);
      g.restore();
    };
    for (const mk of pg.marks) {
      if (mk.k === 's' && !mk.ct) ink.drawMark(g, mk, pg, scale, {});
      else if (mk.k === 's') scrape(mk.x, mk.x + (mk.w || 72 / (mk.cpi || 10)), mk.y);
      else if (mk.k === 'f' || mk.k === 'er') scrape(mk.x0, mk.x1, mk.y);
      else if (mk.k === 'l' && mk.target >= 0) { const t = pg.marks[mk.target]; if (t) scrape(t.x, t.x + (t.w || 72 / (t.cpi || 10)), t.y); }
    }
    return c;
  }

  /** Copy number n off a master, on cheap duplicator paper. */
  dittoCopy(master, pg, scale, n) {
    const W = master.width, H = master.height;
    const rng = mulberry32(hash32(pg.seed, 'ditto', n));
    const out = makeCanvas(W, H);
    const g = out.getContext('2d');
    g.setTransform(scale, 0, 0, scale, 0, 0);
    paintPaper(g, { ...pg, seed: hash32(pg.seed, 'dpaper', n), paper: 'bond', marks: [] }, { x: 0, y: 0, w: pg.w, h: pg.h }, scale, 'bond');
    g.setTransform(1, 0, 0, 1, 0, 0);
    // The dye: purple, soft at the edges, and patchy.
    const dye = makeCanvas(W, H);
    const d = dye.getContext('2d');
    d.filter = `blur(${(0.32 * scale).toFixed(2)}px)`;
    d.drawImage(master, (rng() - 0.5) * 0.4 * scale, (rng() - 0.5) * 0.4 * scale);
    d.filter = 'none';
    // A faint second image where the sheet slipped on the drum.
    d.globalAlpha = 0.16;
    d.drawImage(master, 0.9 * scale, 0.35 * scale);
    d.globalAlpha = 1;
    d.globalCompositeOperation = 'source-in';
    d.fillStyle = DITTO;
    d.fillRect(0, 0, W, H);
    // Streaks along the drum (down the page) and blotches: a low-resolution mask, smoothly stretched.
    const mw = 96, mh = Math.round((96 * H) / W);
    const mask = makeCanvas(mw, mh);
    const mc = mask.getContext('2d');
    const img = mc.createImageData(mw, mh);
    const cols = [];
    let v = 0.9;
    for (let x = 0; x < mw; x++) { v = clamp(v + (rng() - 0.5) * 0.12, 0.62, 1); cols.push(v); }
    const blot = [];
    for (let i = 0; i < 9; i++) blot.push([rng() * mw, rng() * mh, 6 + rng() * 18, 0.65 + rng() * 0.3]);
    const s = dittoStrength(n);
    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < mw; x++) {
        let a = cols[x] * (0.93 + rng() * 0.07);
        for (const [bx, by, br, bv] of blot) { const q = Math.hypot(x - bx, y - by) / br; if (q < 1) a *= bv + (1 - bv) * q; }
        // Copies fade more towards the end of the sheet, where the drum runs dry.
        a *= s * (1 - 0.18 * (1 - s) * (y / mh));
        img.data[(y * mw + x) * 4 + 3] = Math.round(clamp(a, 0, 1) * 255);
      }
    }
    mc.putImageData(img, 0, 0);
    d.globalCompositeOperation = 'destination-in';
    d.imageSmoothingQuality = 'high';
    d.drawImage(mask, 0, 0, W, H);
    g.globalCompositeOperation = 'multiply';
    g.drawImage(dye, 0, 0);
    // A whisper of purple over everything: the spirit carries a little dye where it shouldn't.
    g.globalAlpha = 0.035 * s;
    g.fillStyle = DITTO;
    g.fillRect(0, 0, W, H);
    return out;
  }

  async ditto() {
    const app = this.app;
    const pg = this.sheet();
    if (!pg || !pg.marks.some((m) => m.k === 's')) { app.ui.toast('Type something first: only typed letters go onto the master'); return; }
    const n = pg.idx != null ? livePages(app.state).findIndex((x) => x.pg === pg) + 1 : 1;
    const previewScale = 1.6;
    const master = await this.master(pg, previewScale);
    // Show the typed part of the sheet, not a whole page of blank paper.
    const ss = pg.marks.filter((m) => m.k === 's');
    const bx0 = Math.max(0, Math.min(...ss.map((m) => m.x)) - 24), bx1 = Math.min(pg.w, Math.max(...ss.map((m) => m.x)) + 36);
    const by0 = Math.max(0, Math.min(...ss.map((m) => m.y)) - 30);
    const cw = Math.max(160, bx1 - bx0), ch = Math.min(pg.h - by0, Math.max(110, cw * 0.62, Math.max(...ss.map((m) => m.y)) - by0 + 24));
    const crop = (full) => {
      const c = makeCanvas(Math.round(cw * previewScale), Math.round(ch * previewScale));
      c.getContext('2d').drawImage(full, -bx0 * previewScale, -by0 * previewScale);
      return c;
    };
    let count = clamp(this.app.prefs.dittoCount || 10, 1, MAX_COPIES);
    const first = el('figure', { class: 'ditto-fig' });
    const last = el('figure', { class: 'ditto-fig' });
    const show = (fig, k) => {
      const c = crop(this.dittoCopy(master, pg, previewScale, k));
      c.setAttribute('aria-hidden', 'true');
      fig.replaceChildren(c, el('figcaption', { text: k === 1 ? 'Copy 1' : `Copy ${k}` }));
    };
    show(first, 1);
    show(last, count);
    const out = el('output', { class: 'ditto-count', text: String(count) });
    const range = el('input', { type: 'range', min: '1', max: String(MAX_COPIES), step: '1', value: String(count), 'aria-label': 'Copies to run' });
    const redraw = debounce(() => show(last, count), 120);
    range.addEventListener('input', () => { count = Number(range.value); out.textContent = String(count); redraw(); });
    const body = el('div', { class: 'ditto' },
      el('p', { class: 'dialog-text', text: `A spirit duplicator prints straight off the typed master in purple, each copy a little fainter than the one before. Only the typing goes through${n > 0 ? ` (sheet ${n})` : ''}.` }),
      el('div', { class: 'ditto-figs' }, first, last),
      el('label', { class: 'ditto-run' }, el('span', { text: 'Copies to run' }), range, out));
    const v = await app.dialogs.modal({
      title: 'Ditto copies', body, wide: true,
      buttons: [{ label: 'Cancel', value: null }, { label: 'Save copy 1 as PNG', value: 'png' }, { label: 'Save all as PDF', value: 'pdf', primary: true }],
    });
    if (!v) return;
    this.app.prefs.dittoCount = count;
    this.app.savePrefs();
    const ex = app.exporter, name = `${ex.title()} — ditto`;
    await ex.run('Ditto', async () => {
      if (v === 'png') {
        ex.status('Running copy 1…', true, 1500);
        const m = await this.master(pg, PNG_DPI);
        await ex.savePng(`${name} 1.png`, this.dittoCopy(m, pg, PNG_DPI, 1));
        return;
      }
      const m = await this.master(pg, DITTO_DPI);
      const items = Array.from({ length: count }, (_, i) => async () => ({ canvas: this.dittoCopy(m, pg, DITTO_DPI, i + 1), w: pg.w, h: pg.h }));
      await ex.savePdfPages(`${name} ×${count}.pdf`, items, `${app.doc.title} (ditto copies)`);
    });
  }

  // ── the envelope ─────────────────────────────────────────────────────

  envSize(pg) { return ENVELOPES[pg?.size] || ENVELOPES.A4; }

  /** Lines typed on the machine in use, on its own pitch. */
  typeLines(g, lines, x, y, scale, seedBase) {
    const app = this.app, S = app.state, m = S.m;
    const cpi = cpiOf(S), p = pitchOf(S);
    const prof = machineById(m);
    const ribbon = S.spool[m] || 'black';
    const fakePg = { paper: 'bond' };
    lines.forEach((line, li) => {
      [...line].forEach((ch, ci) => {
        if (!ch.trim()) return;
        const seed = hash32(seedBase, li, ci, ch.charCodeAt(0));
        const mk = { k: 's', i: 0, ch: prof.capsOnly ? ch.toUpperCase() : ch, m, cpi, x: x + ci * p, y: y + li * 12, rb: ribbon, p: 0.92, seed, rl: 0.92, imp: S.cfg.imp ?? 0.8, d: 0, smear: 0 };
        app.ink.drawMark(g, mk, fakePg, scale, {});
      });
    });
  }

  /** The front of the envelope, address typed, stamped and postmarked. */
  renderEnvelope(pg, scale, { to, from, town, seed: envSeed }) {
    const E = this.envSize(pg);
    const W = Math.ceil(E.w * scale), H = Math.ceil(E.h * scale);
    const c = makeCanvas(W, H);
    const g = c.getContext('2d');
    g.setTransform(scale, 0, 0, scale, 0, 0);
    const seed = hash32(envSeed ?? (this.app.doc.seed || 1), 'envelope', to, from);
    const fake = { w: E.w, h: E.h, seed, paper: 'bond', marks: [] };
    paintPaper(g, fake, { x: 0, y: 0, w: E.w, h: E.h }, scale, 'bond');
    // The side flaps show faintly through the paper.
    g.save();
    g.globalCompositeOperation = 'multiply';
    g.strokeStyle = 'rgba(120,110,90,0.045)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(E.w * 0.18, E.h * 0.55); g.lineTo(0, E.h);
    g.moveTo(E.w, 0); g.lineTo(E.w * 0.82, E.h * 0.55); g.lineTo(E.w, E.h);
    g.moveTo(E.w * 0.18, E.h * 0.55); g.lineTo(E.w * 0.5, E.h * 0.42); g.lineTo(E.w * 0.82, E.h * 0.55);
    g.stroke();
    g.restore();
    const toLines = String(to || '').split('\n').map((l) => l.trimEnd()).filter((l, i, a) => l || i < a.length - 1).slice(0, 6);
    const fromLines = String(from || '').split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(0, 4);
    if (fromLines.length) this.typeLines(g, fromLines, 26, 34, scale, hash32(seed, 'from'));
    const p = pitchOf(this.app.state);
    const longest = Math.max(1, ...toLines.map((l) => l.length));
    const ax = clamp(E.w * 0.46, 30, E.w - longest * p - 30);
    const ay = E.h * 0.56 - Math.max(0, toLines.length - 3) * 6;
    if (toLines.length) this.typeLines(g, toLines, ax, ay, scale, hash32(seed, 'to'));
    this.drawStamp(g, E.w - 26 - 58, 22, 58, 70, seed);
    this.drawPostmark(g, E.w - 26 - 58 - 18, 22 + 38, town, seed, scale);
    return { canvas: c, w: E.w, h: E.h };
  }

  /** An invented postage stamp: a little typewriter, engraved in one colour, perforated. */
  drawStamp(dst, x, y, w, h, seed) {
    const rng = mulberry32(hash32(seed, 'stamp'));
    const T = dst.getTransform(), sc = T.a;
    const pad = 3, c = makeCanvas(Math.ceil((w + pad * 2) * sc), Math.ceil((h + pad * 2) * sc));
    const g = c.getContext('2d');
    g.setTransform(sc, 0, 0, sc, pad * sc, pad * sc);
    // Paper with a perforated edge.
    g.fillStyle = '#fbf8f0';
    const r = 1.6, step = 4.4;
    g.beginPath();
    g.rect(0, 0, w, h);
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    for (let i = step / 2; i < w; i += step) { g.beginPath(); g.arc(i, 0, r, 0, Math.PI * 2); g.arc(i, h, r, 0, Math.PI * 2); g.fill(); }
    for (let i = step / 2; i < h; i += step) { g.beginPath(); g.arc(0, i, r, 0, Math.PI * 2); g.arc(w, i, r, 0, Math.PI * 2); g.fill(); }
    g.globalCompositeOperation = 'source-over';
    g.save();
    // The engraving.
    const ink = '#7a2a26';
    g.fillStyle = ink;
    g.fillRect(4.5, 4.5, w - 9, h - 9);
    g.fillStyle = '#fbf8f0';
    g.fillRect(6, 6, w - 12, h - 12);
    g.fillStyle = ink;
    g.fillRect(7.2, 15, w - 14.4, h - 31);
    // A typewriter, in the paper's colour.
    g.save();
    g.translate(w / 2, 15 + (h - 31) / 2 + 2);
    g.fillStyle = '#fbf8f0';
    g.strokeStyle = '#fbf8f0';
    g.lineWidth = 0.9;
    g.beginPath(); g.roundRect(-15, -2, 30, 12, 2); g.fill();          // body
    g.beginPath(); g.roundRect(-18, -9, 36, 4.2, 2); g.fill();          // platen
    g.fillRect(-20, -8.2, 2, 2.6); g.fillRect(18, -8.2, 2, 2.6);        // knobs
    g.beginPath(); g.moveTo(-8, -9); g.lineTo(-7, -17); g.lineTo(7, -17); g.lineTo(8, -9); g.closePath(); g.fill(); // paper
    g.fillStyle = ink;
    for (let row = 0; row < 3; row++) for (let k = 0; k < 7 - row; k++) { g.beginPath(); g.arc(-10.5 + row * 1.5 + k * 3.5, 1.5 + row * 2.6, 0.9, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = ink; g.lineWidth = 0.4;
    for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(-5, -15 + k * 1.6); g.lineTo(5 - (k === 3 ? 4 : 0), -15 + k * 1.6); g.stroke(); }
    g.restore();
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.font = '600 6.4px Oswald, "Courier Prime", sans-serif';
    g.fillText('POSTAGE', w / 2, 12.8);
    g.textAlign = 'right';
    g.font = '600 10px Oswald, "Courier Prime", sans-serif';
    g.fillText('45', w - 8, h - 7.6);
    g.textAlign = 'left';
    g.font = '600 5.2px Oswald, "Courier Prime", sans-serif';
    g.fillText('LETTER POST', 8.6, h - 8.6);
    g.restore();
    // Stuck on slightly crooked, with a hairline shadow.
    dst.save();
    dst.translate(x + w / 2, y + h / 2);
    dst.rotate((rng() - 0.5) * 0.03);
    dst.shadowColor = 'rgba(60,40,20,0.28)'; dst.shadowBlur = 1.4 * sc; dst.shadowOffsetY = 0.5 * sc;
    dst.drawImage(c, -w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2);
    dst.restore();
  }

  /** A circular date stamp and the wavy cancellation lines across the stamp, in uneven black. */
  drawPostmark(g, cx, cy, town, seed, scale) {
    const rng = mulberry32(hash32(seed, 'postmark'));
    const R = 24;
    const size = Math.ceil((R * 2 + 90) * scale);
    const c = makeCanvas(size, size);
    const x = c.getContext('2d');
    x.setTransform(scale, 0, 0, scale, size / 2 - 30 * scale, size / 2);
    x.rotate((rng() - 0.5) * 0.3);
    x.strokeStyle = '#1d1c20'; x.fillStyle = '#1d1c20';
    x.lineWidth = 1.1;
    x.beginPath(); x.arc(0, 0, R, 0, Math.PI * 2); x.stroke();
    x.lineWidth = 0.6;
    x.beginPath(); x.arc(0, 0, R - 9.5, 0, Math.PI * 2); x.stroke();
    // The town around the top.
    const name = String(town || 'Platen').toUpperCase().slice(0, 18);
    x.font = '600 6.2px Oswald, "Courier Prime", sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    const span = Math.min(Math.PI * 1.15, name.length * 0.19);
    [...name].forEach((ch, i) => {
      const a = -Math.PI / 2 - span / 2 + (span * (i + 0.5)) / name.length;
      x.save(); x.translate(Math.cos(a) * (R - 4.8), Math.sin(a) * (R - 4.8)); x.rotate(a + Math.PI / 2); x.fillText(ch, 0, 0); x.restore();
    });
    // The date and time in the middle.
    const d = new Date();
    const pad = (v) => String(v).padStart(2, '0');
    x.font = '600 5.6px Oswald, "Courier Prime", sans-serif';
    x.fillText(`${pad(d.getDate())} ${MONTHS[d.getMonth()]}`, 0, -2.4);
    x.fillText(String(d.getFullYear()), 0, 4);
    x.font = '600 4.4px Oswald, "Courier Prime", sans-serif';
    x.fillText(`${pad(d.getHours())}·${pad(d.getMinutes())}`, 0, R - 4.8);
    // Cancellation: wavy lines running right, over the stamp.
    x.lineWidth = 0.9;
    for (let k = 0; k < 5; k++) {
      const yy = -14 + k * 7;
      x.beginPath();
      for (let t = 0; t <= 58; t += 1.5) { const px = R + 4 + t, py = yy + Math.sin(t * 0.32 + k) * 2; t ? x.lineTo(px, py) : x.moveTo(px, py); }
      x.stroke();
    }
    // Rubber on paper: uneven pressure, gaps, a lighter side.
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 900; i++) {
      x.fillStyle = `rgba(0,0,0,${0.2 + rng() * 0.6})`;
      const px = rng() * size, py = rng() * size, rr = (0.15 + rng() * 0.55) * scale;
      x.beginPath(); x.arc(px, py, rr, 0, Math.PI * 2); x.fill();
    }
    const fade = x.createLinearGradient(0, 0, size, size);
    fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, `rgba(0,0,0,${0.3 + rng() * 0.3})`);
    x.fillStyle = fade; x.fillRect(0, 0, size, size);
    g.save();
    g.globalCompositeOperation = 'multiply';
    g.globalAlpha = 0.86;
    g.drawImage(c, cx - size / 2 / scale + 30, cy - size / 2 / scale, size / scale, size / scale);
    g.restore();
  }

  async envelope() {
    const app = this.app;
    const pg = this.sheet();
    if (!pg) return;
    const P = this.prefs;
    const vals = { to: P.to || '', from: P.from || '', town: P.town || '' };
    const E = this.envSize(pg);
    const fig = el('div', { class: 'env-preview' });
    const draw = () => {
      const { canvas } = this.renderEnvelope(pg, Math.min(1.4, 520 / E.w) * Math.min(window.devicePixelRatio || 1, 2), vals);
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', vals.to ? `Envelope addressed to ${vals.to.replace(/\n/g, ', ')}` : 'Envelope, not addressed yet');
      fig.replaceChildren(canvas);
    };
    const redraw = debounce(draw, 160);
    const area = (key, label, rows, placeholder) => {
      const t = el('textarea', { rows: String(rows), 'aria-label': label, placeholder, spellcheck: 'false' });
      t.value = vals[key];
      t.addEventListener('input', () => { vals[key] = t.value; redraw(); });
      return el('label', { class: 'field' }, el('span', { text: label }), t);
    };
    const pdfBox = el('input', { type: 'checkbox' });
    pdfBox.checked = !!P.pdf;
    const townIn = el('input', { type: 'text', maxlength: '18', placeholder: 'Platen', 'aria-label': 'Town on the postmark' });
    townIn.value = vals.town;
    townIn.addEventListener('input', () => { vals.town = townIn.value; redraw(); });
    draw();
    const body = el('div', { class: 'envelope' },
      fig,
      el('div', { class: 'env-fields' },
        area('to', 'To', 4, 'Ada Lovelace\n12 St James’s Square\nLondon'),
        area('from', 'Return address', 2, ''),
        el('label', { class: 'field' }, el('span', { text: 'Town on the postmark' }), townIn)),
      el('p', { class: 'dialog-text', text: `Sealing folds the letter in three for a ${E.name} envelope and puts it in the letter tray, creases and all. The address is typed on the machine you’re using.` }),
      el('label', { class: 'check' }, pdfBox, el('span', { text: 'Also save the letter in its envelope as a PDF' })));
    const v = await app.dialogs.modal({
      title: 'Put it in an envelope', body, wide: true,
      buttons: [{ label: 'Cancel', value: null }, { label: 'Save the envelope as PNG', value: 'png' }, { label: 'Seal it', value: 'seal', primary: true }],
    });
    Object.assign(P, vals);
    P.pdf = pdfBox.checked;
    app.savePrefs();
    if (!v) return;
    const ex = app.exporter;
    if (v === 'png') {
      await ex.run('Envelope', () => ex.savePng(`${ex.title()} — envelope.png`, this.renderEnvelope(pg, PNG_DPI, vals).canvas));
      return;
    }
    await this.seal(pg, vals);
    // Folded in three: the creases stay on the letter.
    app.append({ t: app.docT(), k: 'fold', page: -1, n: 3, seed: randomSeed() });
    if (pdfBox.checked) {
      await ex.run('Envelope', async () => {
        const sheets = livePages(app.state).map(({ pg: p }) => p);
        const items = [async () => this.renderEnvelope(pg, PNG_DPI, vals),
          ...sheets.map((p) => async () => ({ canvas: await PageSurface.renderFull(app.ink, p, PNG_DPI), w: p.w, h: p.h }))];
        await ex.savePdfPages(`${ex.title()} — in an envelope.pdf`, items, app.doc.title);
      });
    }
    const id = app.doc.id;
    await app.archive.seal(id, { ...vals, size: pg.size });
    app.ui.toast('Sealed. It’s in the letter tray.', { action: 'Open the files', ms: 6000, onAction: () => app.files?.open('tray', id) });
  }

  /**
   * The one show-off moment: the sheet folds in three, the envelope comes up, the letter
   * slides in behind the pocket, the flap closes, it turns over to show the address, and
   * the postmark lands. Layers, bottom to top: the envelope (its back with the flap open,
   * and its front for the turn), the letter, then the pocket and the closing flap.
   */
  async seal(pg, vals) {
    const app = this.app;
    if (app.reducedMotion) return;
    const sheetImg = await PageSurface.renderFull(app.ink, pg, 1.1, { sync: true });
    const env = this.renderEnvelope(pg, 1.6, vals);
    const vh = innerHeight, vw = innerWidth;
    const E = this.envSize(pg);
    const Hs = Math.min(vh * 0.62, (vw * 0.62 * pg.h) / pg.w), Ws = (Hs * pg.w) / pg.h;
    const We = Ws * 1.06, He = (We * E.h) / E.w;
    const url = sheetImg.toDataURL('image/jpeg', 0.85);
    const third = Hs / 3;
    const face = (i, back) => {
      const f = el('div', { class: `fold-face${back ? ' back' : ''}` });
      if (!back) { f.style.backgroundImage = `url(${url})`; f.style.backgroundSize = `${Ws}px ${Hs}px`; f.style.backgroundPosition = `0 ${-i * third}px`; }
      return f;
    };
    const panel = (i, top) => el('div', { class: 'fold-panel', style: { height: `${third}px`, top: `${top}px` } }, face(i), face(i, true));
    const top = panel(0, -third), mid = panel(1, 0), bot = panel(2, third);
    top.style.transformOrigin = '50% 100%';
    bot.style.transformOrigin = '50% 0%';
    const letter = el('div', { class: 'fold-letter', style: { width: `${Ws}px`, height: `${third}px` } }, mid, top, bot);
    const size = { width: `${We}px`, height: `${He}px` };
    const flapA = el('div', { class: 'env-flap', style: { height: `${He * 0.56}px` } });
    const front = el('div', { class: 'env-front' }, env.canvas);
    env.canvas.style.width = '100%'; env.canvas.style.height = '100%';
    const envBox = el('div', { class: 'env-box', style: size }, el('div', { class: 'env-back' }, flapA), front);
    const flapB = el('div', { class: 'env-flap', style: { height: `${He * 0.56}px`, visibility: 'hidden' } });
    const over = el('div', { class: 'env-over', style: size }, el('div', { class: 'env-pocket' }), flapB);
    const stage = el('div', { class: 'fold-stage', 'aria-hidden': 'true' }, envBox, letter, over);
    document.body.append(stage);
    const run = (node, frames, ms, easing = 'cubic-bezier(.3,.7,.2,1)') => node.animate(frames, { duration: ms, easing, fill: 'forwards' }).finished;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const rise = [{ transform: `translateY(${vh * 0.6}px)` }, { transform: 'translateY(0)' }];
    try {
      app.audio.ensure();
      await run(stage, [{ opacity: 0 }, { opacity: 1 }], 220);
      await run(bot, [{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(178deg)' }], 520);
      app.audio.slip?.(120);
      await run(top, [{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(-178deg)' }], 520);
      app.audio.slip?.(120);
      // The envelope comes up under the folded letter, flap open.
      envBox.style.visibility = over.style.visibility = 'visible';
      await Promise.all([run(envBox, rise, 460), run(over, rise, 460),
        run(letter, [{ transform: 'translateY(0)' }, { transform: `translateY(${-He * 0.78}px)` }], 460)]);
      // In it goes, behind the pocket.
      await run(letter, [{ transform: `translateY(${-He * 0.78}px)` }, { transform: `translateY(${He * 0.03}px)` }], 420, 'cubic-bezier(.5,0,.5,1)');
      flapA.style.visibility = 'hidden';
      flapB.style.visibility = 'visible';
      await run(flapB, [{ transform: 'rotateX(180deg)' }, { transform: 'rotateX(0deg)' }], 380);
      // Sealed: the envelope on its own turns over.
      // (flapB carries its own visibility, so hiding its layer alone would leave it hanging.)
      flapA.style.transform = 'rotateX(0deg)';
      flapA.style.backfaceVisibility = 'hidden';
      flapA.style.visibility = 'visible';
      over.style.visibility = letter.style.visibility = flapB.style.visibility = 'hidden';
      await run(envBox, [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }], 600);
      app.audio.stamp();
      await wait(700);
      await run(stage, [{ opacity: 1 }, { opacity: 0 }], 260);
    } catch { /* interrupted */ }
    stage.remove();
  }
}
