// Where documents go when they leave the machine: the desk, the filing cabinet, the shelf
// (binders, and the books they become), the letter tray, the bin. Moving a document is
// metadata (doc.archive); what that does to the paper is events, so it shows for good:
// sealing folds the letter in three, the bin crumples it, the binder punches it.

import { randomSeed } from '../util.js';
import { livePages, purgeSheets, Derivation } from '../model.js';

export const PLACE_NAMES = {
  desk: 'On the desk', cabinet: 'Filing cabinet', shelf: 'Shelf', tray: 'Letter tray', bin: 'Bin',
};
export const COVERS = {
  oxblood: { name: 'Oxblood', cloth: '#6e2428', ink: '#e7cf8f' },
  navy: { name: 'Navy', cloth: '#22304f', ink: '#e2cd92' },
  green: { name: 'Bottle green', cloth: '#24442f', ink: '#e4d096' },
  black: { name: 'Black', cloth: '#1f1d1b', ink: '#d9c48a' },
  buckram: { name: 'Buckram', cloth: '#8c7a55', ink: '#2a2116' },
};
export const BINDERS = {
  marbled: { name: 'Marbled', board: '#3c4a5c' },
  red: { name: 'Red', board: '#8e2f2a' },
  black: { name: 'Black', board: '#26252a' },
  grey: { name: 'Grey', board: '#6f7275' },
};

export const placeOf = (d) => d?.archive?.place || 'desk';

export class Archive {
  constructor(app) {
    this.app = app;
    this.listeners = new Set();
  }

  get store() { return this.app.store; }
  onChange(fn) { this.listeners.add(fn); }
  changed() { for (const fn of this.listeners) fn(); }

  /** Every document (not on its way to deletion), the open one with its live details. */
  all() {
    const app = this.app;
    const docs = this.store.listDocs().filter((d) => !app.pendingDeletes?.has(d.id))
      .map((d) => (d.id === app.doc.id ? { ...d, title: app.doc.title, archive: app.doc.archive || null, open: true } : d));
    // The open document counts even before its first save (a brand-new one isn't in the index yet).
    if (app.doc && app.doc.id !== 'loading' && !docs.some((d) => d.id === app.doc.id)) {
      docs.unshift({ id: app.doc.id, title: app.doc.title, created: app.doc.created, updated: app.doc.updated, pages: 1, words: 0, archive: app.doc.archive || null, open: true });
    }
    return docs;
  }

  in(place) { return this.all().filter((d) => placeOf(d) === place); }

  /** Sheets thrown away from any document, still in the bin. */
  binnedSheets() {
    const out = [];
    for (const d of this.all()) {
      if (placeOf(d) === 'bin') continue;
      for (const page of this.binnedOf(d)) out.push({ doc: d, page, t: d.archive?.binned?.find((b) => b.page === page)?.t || 0 });
    }
    return out.sort((a, b) => b.t - a.t);
  }

  /** Change a document: the open one in place, any other loaded, changed and saved. */
  async edit(id, fn) {
    const app = this.app;
    if (id === app.doc.id) {
      await fn(app.doc, true);
      await app.saveNow(true);
      return app.doc;
    }
    const d = await this.store.loadDoc(id).catch(() => null);
    if (!d) return null;
    await fn(d, false);
    const meta = this.store.index.docs[id] || {};
    await this.store.saveDoc(d, { pages: meta.pages, words: meta.words });
    return d;
  }

  /** Something happens to the paper: on the open document it shows straight away. */
  paper(d, open, ev) {
    const app = this.app;
    if (open) { app.append({ t: app.docT(), ...ev }); return; }
    const last = d.events.length ? d.events[d.events.length - 1].t : 0;
    d.events.push({ t: Math.max(last, Date.now() - d.created), ...ev });
    d.updated = Date.now();
  }

  setPlace(d, place, extra = {}) {
    const a = d.archive || {};
    d.archive = { ...a, ...extra, place, at: Date.now() };
    if (a.place && a.place !== place) d.archive.from = a.place;
  }

  /**
   * A document nothing was ever done in (just the blank sheet it started with, its name never
   * changed, still on the desk) isn't worth keeping once you've moved on from it.
   */
  static untouched(d, meta) {
    const n = meta ? meta.eventCount : d.events?.length;
    const base = (meta ? meta.base : d.base) || 3;
    return n != null && n <= base && /^Untitled — /.test(d.title || '') && placeOf(d) === 'desk';
  }

  /** Leaving a document: if it was never used, it goes (quietly, nothing to throw away). */
  async leaving(doc) {
    if (!doc || doc.id === 'loading' || !Archive.untouched(doc)) return false;
    if (!this.store.index.docs[doc.id]) return true;
    await this.store.deleteDoc(doc.id);
    return true;
  }

  /** On load: clear out empty documents left over from before. */
  async pruneEmpty() {
    const app = this.app;
    for (const d of this.store.listDocs()) {
      if (d.id === app.doc.id || d.words || (d.pages || 1) > 1 || !/^Untitled — /.test(d.title || '') || placeOf(d) !== 'desk') continue;
      const meta = await this.store.getMeta(d.id);
      if (meta && Archive.untouched({ ...d, title: meta.title, archive: meta.archive }, meta)) await this.store.deleteDoc(d.id);
    }
    this.changed();
  }

  /** The open document has gone somewhere: an empty document goes in the machine instead. */
  async clearDesk() {
    const app = this.app;
    const empty = this.store.listDocs().find((d) => d.id !== app.doc.id && placeOf(d) === 'desk' && !d.words && (d.pages || 1) <= 1 && !app.pendingDeletes?.has(d.id));
    const doc = empty ? await this.store.loadDoc(empty.id).catch(() => null) : null;
    await app.openDocObject(doc || app.makeDoc(app.doc), { save: !doc });
  }

  async move(id, place, extra, paperEv) {
    const wasOpen = id === this.app.doc.id;
    await this.edit(id, (d, open) => {
      if (paperEv) this.paper(d, open, paperEv);
      this.setPlace(d, place, extra);
    });
    if (wasOpen && place !== 'desk') await this.clearDesk();
    this.changed();
  }

  // ── the places ───────────────────────────────────────────────────────

  fileAway(id) { return this.move(id, 'cabinet'); }

  /** Into a binder: every sheet gets two (or three) holes, and it goes on the shelf. */
  intoBinder(id, binder = 'marbled') {
    return this.move(id, 'shelf', { kind: 'binder', cover: binder }, { k: 'punch', page: -1, seed: randomSeed() });
  }

  /** A binder becomes a book: bound for good, read rather than typed on. */
  bind(id, cover, spine) {
    return this.move(id, 'shelf', { kind: 'book', cover, spine: spine || undefined });
  }

  /** Sealed in an envelope: the letter goes in the tray (post.js folds it in three first). */
  seal(id, env) {
    return this.move(id, 'tray', { env: { to: env.to || '', from: env.from || '', town: env.town || '', size: env.size || 'A4', t: Date.now() } });
  }

  /** Into the bin, scrunched up. */
  throwAway(id) {
    return this.move(id, 'bin', {}, { k: 'crumple', page: -1, seed: randomSeed() });
  }

  /** Out of wherever it is, onto the desk and into the machine. */
  async takeOut(id) {
    const app = this.app;
    await this.edit(id, (d) => { this.setPlace(d, 'desk'); });
    if (id !== app.doc.id) await app.openDocument(id);
    app.menu?.close();
    this.changed();
  }

  // ── sheets in the bin ────────────────────────────────────────────────

  /** A sheet of the open document was thrown away (it was crumpled first). */
  sheetBinned(page) {
    const app = this.app, S = app.state;
    const a = app.doc.archive || { place: 'desk', at: 0 };
    // Sheets thrown away before there was a bin are in it too.
    const binned = a.binned || S.pages.map((pg, i) => ({ page: i, t: 0 })).filter(({ page: i }) => S.discarded?.[i] && i !== page && S.pages[i].marks.some((m) => m.k === 's'));
    app.doc.archive = { ...a, binned: [...binned.filter((b) => b.page !== page), { page, t: Date.now() }] };
    this.changed();
  }

  sheetRestored(page) {
    const a = this.app.doc.archive;
    if (a?.binned) a.binned = a.binned.filter((b) => b.page !== page);
    this.changed();
  }

  /**
   * One sheet into the bin, crumpled, the rest of the document stays where it is.
   * The open document's sheet goes the usual way (with the machine feeding paper if needed).
   */
  async throwSheet(id, page) {
    const app = this.app;
    if (id === app.doc.id) { app.performTrash(page, { silent: true }); return; }
    await this.edit(id, (d) => {
      const s = d.settings || {};
      const S = new Derivation(d).state;
      const others = livePages(S).filter((p) => p.i !== page);
      const ev = { k: 'sheetDiscard', page, paper: s.paper || 'bond', size: s.paperSize || 'A4' };
      // Put away, it isn't in a machine: no fresh sheet is fed, the carriage just goes back to another sheet.
      if (page === S.page && others.length) ev.to = (others.filter((p) => p.i < page).pop() || others[0]).i;
      this.paper(d, false, { k: 'crumple', page, seed: randomSeed() });
      this.paper(d, false, ev);
      const a = d.archive || { place: 'desk', at: 0 };
      d.archive = { ...a, binned: [...(a.binned || []).filter((b) => b.page !== page), { page, t: Date.now() }] };
    });
    this.changed();
  }

  /** A document's sheets in the bin: the open one is checked against its sheets, so one that's back out never shows. */
  binnedOf(d) { return d.id === this.app.doc.id ? this.binnedPages() : (d.archive?.binned || []).map((b) => b.page); }

  /** Thrown-away sheets of the open document that are still in the bin. */
  binnedPages() {
    const app = this.app, S = app.state;
    const gone = (i) => S.discarded?.[i] && !S.burnt?.[i] && S.pages[i]?.marks.some((m) => m.k === 's');
    const b = app.doc.archive?.binned;
    return b ? b.map((x) => x.page).filter(gone) : S.pages.map((_, i) => i).filter(gone);
  }

  /**
   * Fish a sheet out of the bin: it goes back into its document, wherever that is (folder,
   * binder, envelope or desk), still crumpled. Returns where that is.
   */
  async fishSheet(id, page) {
    const app = this.app;
    if (id === app.doc.id) { app.restoreSheet(page); app.menu?.close(); return 'desk'; }
    let place = 'desk';
    await this.edit(id, (d) => {
      this.paper(d, false, { k: 'sheetRestore', page });
      const a = d.archive || { place: 'desk', at: 0 };
      d.archive = { ...a, binned: (a.binned || []).filter((b) => b.page !== page) };
      place = a.place || 'desk';
    });
    this.changed();
    return place;
  }

  /** Fish a whole document out: onto the desk, crumpled, into the machine. */
  async fishOut(id) { await this.takeOut(id); }

  /** Burnt: the whole document, every sheet, gone for good at once (no bin to fish it out of). */
  async burnDoc(id) {
    const app = this.app;
    if (id === app.doc.id) await this.clearDesk();
    app.search?.forget(id);
    await this.store.deleteDoc(id);
    this.changed();
  }

  /** Empty the bin: thrown-away documents are deleted, thrown-away sheets are gone for good. */
  async emptyBin() {
    const app = this.app;
    for (const d of this.in('bin')) {
      if (d.id === app.doc.id) await this.clearDesk();
      await this.store.deleteDoc(d.id);
    }
    // Thrown-away sheets: everything that was put on them is wiped from the document's history too,
    // and every stored chunk is written again (the old ones still hold the words).
    for (const d of this.all()) {
      const pages = this.binnedOf(d);
      if (!pages.length && !d.archive?.binned?.length) continue;
      await this.edit(d.id, (doc, open) => {
        purgeSheets(doc, pages);
        doc.archive = { ...(doc.archive || { place: 'desk', at: 0 }), binned: [] };
        doc._saved = 0;
        doc.updated = Date.now();
        if (open) app.rederive();
      });
      // The words kept for searching go too: they'd still find what was on those sheets.
      app.search?.forget(d.id);
      await this.store.dropText(d.id);
    }
    app.pagestack?.update();
    this.changed();
  }

  /** How many sheets a document has, for labels. */
  static sheetCount(S) { return livePages(S).length; }
}
