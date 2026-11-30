// Searching your files: titles and every word typed on every sheet, the open document included.
//
// Each document's words are kept in a record of their own beside it (store getText/putText),
// written when it leaves the machine and otherwise worked out from its history the first time
// it's searched. The record carries the document's last-changed time, so an old one is never
// trusted. Emptying the bin drops the records of the documents it wiped.
//
// Matching ignores case and accents ("Ő" finds "o", "e" finds "é"); every word of the search
// must be somewhere in the document, its title or its sheets.

import { Derivation, sheetTexts } from '../model.js';
import { placeOf } from './archive.js';

/** Lower case without accents, with where each folded letter came from in the original. */
export function fold(s) {
  let out = '';
  const map = [];
  for (let i = 0; i < s.length; i++) {
    const f = s[i].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (let j = 0; j < f.length; j++) { out += f[j]; map.push(i); }
  }
  return { s: out, map };
}

export const searchTerms = (q) => fold(q).s.split(/\s+/).filter(Boolean);

/** Where the terms are in a text, as merged [from, to) ranges of the original. */
function hitsIn(F, terms, limit = 60) {
  const r = [];
  for (const t of terms) {
    let i = F.s.indexOf(t);
    while (i >= 0 && r.length < limit) {
      r.push([F.map[i], F.map[i + t.length - 1] + 1]);
      i = F.s.indexOf(t, i + t.length);
    }
  }
  r.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const h of r) {
    const last = out[out.length - 1];
    if (last && h[0] <= last[1]) last[1] = Math.max(last[1], h[1]); else out.push([...h]);
  }
  return out;
}

/** A piece of text as plain and matched runs: [{ text, hit }]. */
function segments(text, hits, from = 0, to = text.length) {
  const out = [];
  let at = from;
  for (const [a, b] of hits) {
    if (b <= from || a >= to) continue;
    if (a > at) out.push({ text: text.slice(at, a), hit: false });
    out.push({ text: text.slice(Math.max(a, at), Math.min(b, to)), hit: true });
    at = Math.min(b, to);
  }
  if (at < to) out.push({ text: text.slice(at, to), hit: false });
  return out.map((s) => ({ ...s, text: s.text.replace(/\s+/g, ' ') }));
}

/** A line or two around the first match, cut at word boundaries. */
function snippet(text, hits, before = 48, span = 170) {
  const first = hits[0]?.[0] ?? 0;
  let a = Math.max(0, first - before);
  if (a > 0) { const sp = text.lastIndexOf(' ', a); a = sp > first - before - 18 && sp >= 0 ? sp + 1 : a; }
  let b = Math.min(text.length, a + span);
  if (b < text.length) { const sp = text.indexOf(' ', b); if (sp >= 0 && sp - b < 18) b = sp; }
  const segs = segments(text, hits, a, b);
  if (segs.length && !segs[0].hit) segs[0].text = segs[0].text.replace(/^\s+/, '');
  return { segs, cutStart: a > 0, cutEnd: b < text.length };
}

export class Search {
  constructor(app) {
    this.app = app;
    this.cache = new Map(); // id -> { key, sheets: [{ p, t, live, f }] }
    this.token = 0;
  }

  /** Forget what's known of a document's words (its sheets were wiped). */
  forget(id) { this.cache.delete(id); }

  keyOf(entry) { return String(entry.updated || 0); }

  /** The open document's words, kept in a record beside it for next time (it's leaving the machine). */
  remember(doc, state) {
    this.app.store.putText(doc.id, { key: String(doc.updated || 0), sheets: sheetTexts(state) });
  }

  known(entry) {
    if (entry.id === this.app.doc.id) return true;
    return this.cache.get(entry.id)?.key === this.keyOf(entry);
  }

  /** A document's sheets with their words, from memory, its record, or (failing those) its history. */
  async sheetsOf(entry) {
    const app = this.app;
    if (entry.id === app.doc.id) {
      const key = `open:${app.doc.events.length}`;
      const c = this.cache.get(entry.id);
      return c && c.key === key ? c.sheets : this.keep(entry.id, key, sheetTexts(app.state));
    }
    const key = this.keyOf(entry);
    const c = this.cache.get(entry.id);
    if (c && c.key === key) return c.sheets;
    const rec = await app.store.getText(entry.id);
    if (rec && rec.key === key && Array.isArray(rec.sheets)) return this.keep(entry.id, key, rec.sheets);
    const doc = await app.store.loadDoc(entry.id).catch(() => null);
    if (!doc) return this.keep(entry.id, key, []);
    const sheets = sheetTexts(new Derivation(doc).state);
    app.store.putText(entry.id, { key, sheets });
    return this.keep(entry.id, key, sheets);
  }

  keep(id, key, sheets) {
    const s = sheets.map((x) => ({ p: x.p, t: x.t || '', live: x.live !== false, f: fold(x.t || '') }));
    this.cache.set(id, { key, sheets: s });
    return s;
  }

  /**
   * How a document matches the terms, or null. Sheets thrown in the bin count, and say so;
   * wiped ones (thrown and the bin emptied) are blank and never match.
   */
  match(entry, sheets, terms) {
    const title = entry.title || 'Untitled';
    const TF = fold(title);
    const binned = new Set(this.app.archive.binnedOf(entry));
    let n = 0;
    const rows = [];
    for (const sh of sheets || []) {
      if (!sh.live && !binned.has(sh.p)) continue;
      const live = sh.live && !binned.has(sh.p);
      if (live) n++;
      const found = terms.filter((t) => sh.f.s.includes(t));
      if (found.length) rows.push({ sh, found, n: live ? n : null, bin: !live });
    }
    for (const t of terms) if (!TF.s.includes(t) && !rows.some((r) => r.found.includes(t))) return null;
    // The best sheet: the one with the most of the words (the first of those), live before binned.
    rows.sort((a, b) => b.found.length - a.found.length || a.bin - b.bin || a.sh.p - b.sh.p);
    const best = rows[0];
    const titleHits = hitsIn(TF, terms);
    return {
      entry,
      place: placeOf(entry),
      title: segments(title, titleHits),
      titleHit: titleHits.length > 0,
      sheet: best ? { p: best.sh.p, n: best.n, bin: best.bin, ...snippet(best.sh.t, hitsIn(best.sh.f, terms)) } : null,
      more: Math.max(0, rows.length - 1),
    };
  }

  /**
   * Every document matching q, best first. Words not yet known are read a few documents at a time,
   * with onUpdate(results, left) after each batch; a newer search stops an older one.
   */
  async run(q, onUpdate) {
    const token = ++this.token;
    const terms = searchTerms(q);
    if (!terms.length) { onUpdate([], 0); return; }
    const app = this.app;
    const entries = app.archive.all();
    const found = new Map();
    const order = (a, b) => (a.place === 'bin') - (b.place === 'bin') || b.titleHit - a.titleHit || (b.entry.open ? 1 : 0) - (a.entry.open ? 1 : 0) || (b.entry.updated || 0) - (a.entry.updated || 0);
    const list = () => [...found.values()].sort(order);
    const later = [];
    for (const e of entries) {
      if (!this.known(e)) { later.push(e); continue; }
      const m = this.match(e, await this.sheetsOf(e), terms);
      if (m) found.set(e.id, m);
    }
    if (token !== this.token) return;
    onUpdate(list(), later.length);
    let t0 = performance.now();
    for (let i = 0; i < later.length; i++) {
      const e = later[i];
      const sheets = await this.sheetsOf(e);
      if (token !== this.token) return;
      const m = this.match(e, sheets, terms);
      if (m) found.set(e.id, m);
      if (performance.now() - t0 > 140 || i === later.length - 1) {
        onUpdate(list(), later.length - i - 1);
        t0 = performance.now();
        await new Promise((r) => setTimeout(r, 0)); // let the page breathe between batches
        if (token !== this.token) return;
      }
    }
  }

  cancel() { this.token++; }
}
