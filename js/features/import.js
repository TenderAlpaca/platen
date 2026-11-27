// Import: .platen.json backups (restored exactly) and .txt (opened in Auto-type).

import { decodeEvent, migrateDoc, SCHEMA_VERSION } from '../model.js';
import { uid } from '../util.js';
import { MACHINES } from '../profiles.js';

const MAX_BYTES = 60 * 1024 * 1024;

export async function importFile(app, file) {
  if (!file) return;
  if (file.size > MAX_BYTES) { app.ui.toast('That file is too large to import'); return; }
  const name = file.name.toLowerCase();
  if (name.endsWith('.txt') || file.type === 'text/plain') {
    const text = await file.text();
    app.autotype.dialog(text);
    return;
  }
  if (name.endsWith('.json')) {
    let data;
    try { data = JSON.parse(await file.text()); } catch { app.ui.toast('That file isn’t valid JSON'); return; }
    const doc = parseBackup(data);
    if (!doc) { app.ui.toast('That isn’t a Platen backup'); return; }
    if (app.store.index.docs[doc.id]) {
      doc.id = uid('d');
      doc.title = `${doc.title} (imported)`;
    }
    await app.openDocObject(doc, { save: true });
    app.ui.toast(`Imported “${doc.title}”`);
    return;
  }
  app.ui.toast('Choose a .platen.json backup or a .txt file');
}

export function parseBackup(data) {
  if (!data || data.format !== 'platen' || !data.doc || !Array.isArray(data.doc.events)) return null;
  const d = data.doc;
  const ids = new Set(MACHINES.map((m) => m.id));
  const events = [];
  for (const t of d.events) {
    if (!Array.isArray(t) || typeof t[0] !== 'number' || typeof t[1] !== 'number') return null;
    const e = decodeEvent(t);
    if (!e.k) return null;
    if ((e.k === 'strike' || e.k === 'machine') && !ids.has(e.m)) return null;
    if (e.k === 'strike' && (typeof e.ch !== 'string' || [...e.ch].length !== 1)) return null;
    events.push(e);
  }
  if (events.length < 3) return null;
  const doc = migrateDoc({
    id: typeof d.id === 'string' && /^[A-Za-z0-9_.~:@+-]{1,80}$/.test(d.id) ? d.id : uid('d'),
    title: String(d.title || 'Imported').slice(0, 120),
    created: Number(d.created) || Date.now(), updated: Number(d.updated) || Date.now(),
    v: Number(d.v) || SCHEMA_VERSION, seed: (Number(d.seed) >>> 0) || 1,
    settings: d.settings || {}, machine: ids.has(d.machine) ? d.machine : 'olivetti', base: Number(d.base) || 3, events,
  });
  doc._saved = 0;
  return doc;
}
