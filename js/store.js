// Storage adapters: the `db` capability (per-user private path), then
// IndexedDB, then in-memory (with a visible "Not saved" badge).
// Events are stored as compact tuples in chunks of CHUNK_SIZE, append-only.

import { withTimeout } from './util.js';
import { CHUNK_SIZE, encodeEvent, decodeEvent, migrateDoc, SCHEMA_VERSION } from './model.js';

const LOAD_TIMEOUT = 10000;

// ── db capability ──────────────────────────────────────────────────────
class DbAdapter {
  constructor(db, uid) {
    this.db = db; this.uid = uid; this.name = 'db';
    this.root = `data/users/${uid}`;
  }
  idx() { return this.db.doc(`${this.root}/docs`); }
  meta(id) { return this.db.doc(`${this.root}/docs/${id}/meta`); }
  text(id) { return this.db.doc(`${this.root}/docs/${id}/text`); }
  chunk(id, n) { return this.db.doc(`${this.root}/docs/${id}/pages/${n}/events`); }
  async getIndex() { const s = await this.idx().get(); return s.exists ? s.data() : null; }
  async putIndex(v) { await this.idx().set(v); }
  async getMeta(id) { const s = await this.meta(id).get(); return s.exists ? s.data() : null; }
  async putMeta(id, v) { await this.meta(id).set(v); }
  async getText(id) { const s = await this.text(id).get(); return s.exists ? s.data() : null; }
  async putText(id, v) { await this.text(id).set(v); }
  async delText(id) { await this.text(id).delete(); }
  async getChunk(id, n) { const s = await this.chunk(id, n).get(); return s.exists ? s.data().e : null; }
  async putChunk(id, n, e) { await this.chunk(id, n).set({ n, e }); }
  async delDoc(id, chunks) {
    for (let n = 0; n < chunks; n++) await this.chunk(id, n).delete();
    await this.meta(id).delete();
    await this.text(id).delete().catch(() => {});
  }
  async getPrefs() { const s = await this.db.doc(`${this.root}/prefs`).get(); return s.exists ? s.data() : null; }
  async putPrefs(p) { await this.db.doc(`${this.root}/prefs`).set(p); }
}

// ── IndexedDB ──────────────────────────────────────────────────────────
function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

class IdbAdapter {
  constructor(idb) { this.idb = idb; this.name = 'idb'; }
  static async open() {
    if (!('indexedDB' in window)) throw new Error('no idb');
    const r = indexedDB.open('platen', 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      db.createObjectStore('meta');
      db.createObjectStore('chunks');
      db.createObjectStore('kv');
    };
    const idb = await withTimeout(req(r), 4000, null);
    if (!idb) throw new Error('idb open failed');
    const a = new IdbAdapter(idb);
    await a.put('kv', '__probe', Date.now()); // throws if writes are blocked
    return a;
  }
  tx(store, mode) { return this.idb.transaction(store, mode).objectStore(store); }
  get(store, key) { return req(this.tx(store, 'readonly').get(key)); }
  put(store, key, val) { return req(this.tx(store, 'readwrite').put(val, key)); }
  del(store, key) { return req(this.tx(store, 'readwrite').delete(key)); }
  getIndex() { return this.get('kv', 'index'); }
  putIndex(v) { return this.put('kv', 'index', v); }
  getMeta(id) { return this.get('meta', id); }
  putMeta(id, v) { return this.put('meta', id, v); }
  getText(id) { return this.get('meta', `text:${id}`); }
  putText(id, v) { return this.put('meta', `text:${id}`, v); }
  delText(id) { return this.del('meta', `text:${id}`); }
  async getChunk(id, n) { const v = await this.get('chunks', `${id}:${n}`); return v ? v.e : null; }
  putChunk(id, n, e) { return this.put('chunks', `${id}:${n}`, { n, e }); }
  async delDoc(id, chunks) { for (let n = 0; n < chunks; n++) await this.del('chunks', `${id}:${n}`); await this.del('meta', id); await this.del('meta', `text:${id}`); }
  getPrefs() { return this.get('kv', 'prefs'); }
  putPrefs(p) { return this.put('kv', 'prefs', p); }
}

// ── Memory ─────────────────────────────────────────────────────────────
class MemoryAdapter {
  constructor() { this.name = 'memory'; this.m = new Map(); }
  async getIndex() { return this.m.get('index') || null; }
  async putIndex(v) { this.m.set('index', structuredClone(v)); }
  async getMeta(id) { return this.m.get('meta:' + id) || null; }
  async putMeta(id, v) { this.m.set('meta:' + id, structuredClone(v)); }
  async getText(id) { return this.m.get('text:' + id) || null; }
  async putText(id, v) { this.m.set('text:' + id, structuredClone(v)); }
  async delText(id) { this.m.delete('text:' + id); }
  async getChunk(id, n) { return this.m.get(`c:${id}:${n}`) || null; }
  async putChunk(id, n, e) { this.m.set(`c:${id}:${n}`, e.slice()); }
  async delDoc(id, chunks) { for (let n = 0; n < chunks; n++) this.m.delete(`c:${id}:${n}`); this.m.delete('meta:' + id); this.m.delete('text:' + id); }
  async getPrefs() { return this.m.get('prefs') || null; }
  async putPrefs(p) { this.m.set('prefs', structuredClone(p)); }
}

export class Store {
  constructor() {
    this.adapter = null;
    this.index = { docs: {}, last: null, cam: null };
    this.listeners = new Set();
    this.status = { state: 'idle', at: 0, msg: '' };
    this.chain = Promise.resolve();
    this.notes = [];
  }

  get backend() { return this.adapter ? this.adapter.name : 'none'; }

  onStatus(fn) { this.listeners.add(fn); fn(this.status); }
  setStatus(state, msg = '') {
    this.status = { state, at: Date.now(), msg };
    for (const fn of this.listeners) fn(this.status);
  }

  /** Pick a backend: db (time-limited to 10 s), then IndexedDB, then memory. */
  async init() {
    const claude = window.claude;
    if (claude && typeof claude.use === 'function') {
      try {
        const got = await withTimeout((async () => {
          const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
          if (!db || !user) return null;
          const uid = await user.id();
          if (!uid) return null;
          const a = new DbAdapter(db, uid);
          const idx = await a.getIndex();
          return { a, idx };
        })(), LOAD_TIMEOUT, null);
        if (got) {
          this.adapter = got.a;
          this.index = normIndex(got.idx);
          this.setStatus('saved', '');
          return this.backend;
        }
        this.notes.push('Account storage did not answer within 10 s');
      } catch (e) {
        this.notes.push('Account storage unavailable');
      }
    }
    try {
      this.adapter = await IdbAdapter.open();
      this.index = normIndex(await this.adapter.getIndex());
      this.setStatus('saved', '');
      return this.backend;
    } catch {
      this.notes.push('Browser storage unavailable');
    }
    this.adapter = new MemoryAdapter();
    this.setStatus('unavailable', 'Not saved — storage unavailable');
    return this.backend;
  }

  /** Serialize writes: one at a time. */
  enqueue(fn) {
    const p = this.chain.then(fn, fn);
    this.chain = p.catch(() => {});
    return p;
  }

  listDocs() {
    return Object.values(this.index.docs).sort((a, b) => b.updated - a.updated);
  }

  async loadDoc(id) {
    const meta = await withTimeout(this.adapter.getMeta(id), LOAD_TIMEOUT, null);
    if (!meta) return null;
    const events = [];
    // All the chunks at once: one round trip's wait rather than one per chunk.
    const chunks = await Promise.all(Array.from({ length: meta.chunkCount || 0 }, (_, n) => withTimeout(this.adapter.getChunk(id, n), LOAD_TIMEOUT, null)));
    for (const e of chunks) {
      if (!e) break;
      for (const t of e) events.push(decodeEvent(t));
    }
    const doc = migrateDoc({
      id: meta.id, title: meta.title, created: meta.created, updated: meta.updated, v: meta.v || SCHEMA_VERSION,
      seed: meta.seed >>> 0, settings: meta.settings, machine: meta.machine, base: meta.base || 3, events, thumb: meta.thumb || null,
      archive: normArchive(meta.archive),
    });
    doc._saved = events.length;
    return doc;
  }

  /** Persist new event chunks, the meta record and the index entry. */
  saveDoc(doc, info = {}) {
    if (!this.adapter) return Promise.resolve(false);
    return this.enqueue(async () => {
      this.setStatus(this.backend === 'memory' ? 'unavailable' : 'saving', this.backend === 'memory' ? 'Not saved — storage unavailable' : '');
      try {
        const n = doc.events.length;
        const saved = Math.min(doc._saved || 0, n);
        const from = Math.floor(saved / CHUNK_SIZE);
        const to = Math.floor(Math.max(0, n - 1) / CHUNK_SIZE);
        for (let c = from; c <= to; c++) {
          if (c * CHUNK_SIZE >= n && c > 0) break;
          await this.adapter.putChunk(doc.id, c, doc.events.slice(c * CHUNK_SIZE, (c + 1) * CHUNK_SIZE).map(encodeEvent));
        }
        const chunkCount = Math.max(1, Math.ceil(n / CHUNK_SIZE));
        if (info.thumb) doc.thumb = info.thumb;
        const meta = {
          id: doc.id, title: doc.title, created: doc.created, updated: doc.updated, v: doc.v, seed: doc.seed,
          settings: doc.settings, machine: doc.machine, base: doc.base || 3, eventCount: n, chunkCount,
          pages: info.pages ?? 1, words: info.words ?? 0, thumb: doc.thumb || null, archive: normArchive(doc.archive),
        };
        await this.adapter.putMeta(doc.id, meta);
        this.index.docs[doc.id] = { id: doc.id, title: doc.title, created: doc.created, updated: doc.updated, pages: meta.pages, words: meta.words, machine: doc.machine, chunkCount, archive: meta.archive };
        this.index.last = doc.id;
        if (info.cam) this.index.cam = info.cam;
        await this.adapter.putIndex(this.index);
        doc._saved = n;
        if (this.backend === 'memory') this.setStatus('unavailable', 'Not saved — storage unavailable');
        else this.setStatus('saved');
        return true;
      } catch (e) {
        const quota = e && e.code === 'quota_exceeded';
        this.setStatus('error', quota ? 'Storage is full — delete a document to keep saving' : 'Save failed — will retry');
        return false;
      }
    });
  }

  saveIndexExtras(extra) {
    Object.assign(this.index, extra);
    return this.enqueue(() => this.adapter.putIndex(this.index).catch(() => {}));
  }

  async getMeta(id) { try { return await this.adapter.getMeta(id); } catch { return null; } }

  // The words on a document's sheets, kept apart from it for searching (see features/search.js).
  async getText(id) { try { return await withTimeout(this.adapter.getText(id), LOAD_TIMEOUT, null); } catch { return null; } }
  putText(id, v) { return this.enqueue(() => this.adapter.putText(id, v).catch(() => {})); }
  dropText(id) { return this.enqueue(() => this.adapter.delText(id).catch(() => {})); }

  deleteDoc(id) {
    return this.enqueue(async () => {
      const entry = this.index.docs[id];
      delete this.index.docs[id];
      if (this.index.last === id) this.index.last = null;
      try {
        await this.adapter.putIndex(this.index);
        await this.adapter.delDoc(id, entry ? entry.chunkCount || 1 : 1);
      } catch { /* best effort */ }
    });
  }

  async getPrefs() { try { return (await withTimeout(this.adapter.getPrefs(), 4000, null)) || {}; } catch { return {}; } }
  savePrefs(p) { return this.enqueue(() => this.adapter.putPrefs(p).catch(() => {})); }
}

/**
 * Where a document lives when it isn't in the machine, and what's been done to it:
 * place (desk, cabinet, shelf, tray, bin), where it was before (from), binder or book,
 * its cover, the envelope it's sealed in, and its sheets that are in the bin.
 */
const PLACES = ['desk', 'cabinet', 'shelf', 'tray', 'bin'];
export function normArchive(a) {
  if (!a || typeof a !== 'object') return null;
  const out = { place: PLACES.includes(a.place) ? a.place : 'desk', at: Number.isFinite(a.at) ? a.at : 0 };
  if (PLACES.includes(a.from)) out.from = a.from;
  if (a.kind === 'binder' || a.kind === 'book') out.kind = a.kind;
  if (typeof a.cover === 'string') out.cover = a.cover.slice(0, 20);
  if (typeof a.spine === 'string') out.spine = a.spine.slice(0, 80);
  if (a.env && typeof a.env === 'object') out.env = { to: String(a.env.to || '').slice(0, 400), from: String(a.env.from || '').slice(0, 400), town: String(a.env.town || '').slice(0, 18), size: String(a.env.size || 'A4').slice(0, 12), t: Number(a.env.t) || 0 };
  if (Array.isArray(a.binned)) out.binned = a.binned.filter((b) => b && Number.isInteger(b.page) && b.page >= 0).slice(0, 500).map((b) => ({ page: b.page, t: Number(b.t) || 0 }));
  return out;
}

function normIndex(v) {
  const idx = v && typeof v === 'object' ? v : {};
  return { docs: idx.docs && typeof idx.docs === 'object' ? { ...idx.docs } : {}, last: idx.last || null, cam: idx.cam || null };
}
