// Export (PNG per sheet at 300 DPI, PDF via jsPDF, plain text, .platen.json
// backup) through the downloads capability, with Copy and preview fallbacks.

import { el, escapeHtml } from '../util.js';
import { PageSurface } from '../render/page.js';
import { docText, encodeEvent, MM, livePages } from '../model.js';

const JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const DPI_SCALE = 300 / 72;

function fmtSize(n) {
  return n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n > 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`;
}

function safeName(s) {
  return (String(s || 'Untitled').replace(/[^\p{L}\p{N} _-]+/gu, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled');
}

function canvasBlob(c, type, q) {
  return new Promise((res) => c.toBlob((b) => res(b), type, q));
}

let jspdfPromise = null;
const JSPDF_LOCAL = 'js/vendor/jspdf-2.5.1.umd.min.js';

function loadScript(src, ms) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; s.remove(); reject(new Error('timeout')); } }, ms);
    s.onload = () => { if (done) return; done = true; clearTimeout(t); resolve(); };
    s.onerror = () => { if (done) return; done = true; clearTimeout(t); s.remove(); reject(new Error('load failed')); };
    document.head.append(s);
  });
}

/** jsPDF 2.5.1 from cdnjs; if that can't load here, the identical pinned build shipped with the page. */
function loadJsPdf() {
  const ok = () => window.jspdf && window.jspdf.jsPDF;
  if (ok()) return Promise.resolve(window.jspdf.jsPDF);
  if (!jspdfPromise) {
    jspdfPromise = loadScript(JSPDF_URL, 6000)
      .then(() => { if (!ok()) throw new Error('missing'); })
      .catch(() => loadScript(JSPDF_LOCAL, 15000))
      .then(() => { if (!ok()) throw new Error('jsPDF missing'); return window.jspdf.jsPDF; })
      .catch((e) => { jspdfPromise = null; throw e; });
  }
  return jspdfPromise;
}

export class Exporter {
  constructor(app) {
    this.app = app;
    this.dl = undefined;
  }

  /** Resolve the downloads capability (null when unavailable). */
  async downloads() {
    if (this.dl !== undefined) return this.dl;
    if (!window.claude || typeof window.claude.use !== 'function') {
      // A plain web page (GitHub Pages, a local server): the browser's own download.
      this.dl = {
        local: true,
        save: async ({ filename, data }) => {
          const blob = data instanceof Blob ? data : new Blob([data]);
          const url = URL.createObjectURL(blob);
          const a = Object.assign(document.createElement('a'), { href: url, download: filename, hidden: true });
          document.body.append(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
          return { status: 'saved' };
        },
      };
      return this.dl;
    }
    try { this.dl = await window.claude.use('downloads'); } catch { this.dl = null; }
    return this.dl;
  }

  /** Show export progress both as a toast and in the menu's export status line. */
  status(text, toast = true, ms = 2600) {
    this.lastStatus = text;
    this.app.ui.menu?.setExportStatus?.(text);
    if (toast) this.app.ui.toast(text, { ms });
  }

  /** Save one file; returns true if saved, null if declined, false on failure. Reports the outcome honestly. */
  async save(filename, data) {
    const dl = await this.downloads();
    if (!dl) { this.status('Downloads are not available here — use Copy text or the sheet images'); return false; }
    if (data == null || (data instanceof Blob && !data.size)) { this.status('Export failed — the file came out empty'); return false; }
    const size = data instanceof Blob ? data.size : data.byteLength ?? data.length ?? 0;
    if (!dl.local) this.status(`Confirm the download of “${filename}” (${fmtSize(size)})`, false);
    try {
      const r = await dl.save({ filename, data });
      this.status(r && r.status === 'delivered' ? `Sent “${filename}”` : `Saved “${filename}”`);
      return true;
    } catch (e) {
      const code = (e && e.code) || 'unavailable';
      const msg = {
        declined: 'Download cancelled',
        rate_limited: 'Another download prompt is open — try again in a moment',
        too_large: 'That file is too large to save here',
        host_unavailable: 'This app can’t save files — open the page in a browser to download',
        rejected_extension: 'That file type can’t be saved here',
        bad_request: 'The file couldn’t be handed over',
      }[code] || 'Download unavailable here';
      this.status(code === 'declined' ? msg : `${msg} (${code})`, true, 4500);
      if (code === 'unavailable' || code === 'not_granted' || code === 'capability_disabled' || code === 'capability_removed' || code === 'host_unavailable') {
        this.dl = null;
        this.app.ui.menu?.refreshExport();
      }
      return code === 'declined' ? null : false;
    }
  }

  liveState() { return this.app.replay.open ? this.app.replay.liveDeriv.state : this.app.state; }
  title() { return safeName(this.app.doc.title); }

  sheets(withCarbon) {
    const live = livePages(this.liveState()).map(({ pg, n }) => ({ pg, i: n - 1, carbon: false }));
    return withCarbon ? [...live, ...live.map((s) => ({ ...s, carbon: true }))] : live;
  }

  async renderSheet(s, scale, opts = {}) {
    return PageSurface.renderFull(this.app.ink, s.pg, scale, { carbon: s.carbon, carbonColor: this.app.doc.settings.carbonColor, ...opts });
  }

  /** Run an export with a visible start and an honest error if anything fails. */
  async run(label, fn) {
    if (this.busy) { this.app.ui.toast('An export is already running'); return; }
    this.busy = true;
    try { await fn(); } catch (e) { console.error(e); this.status(`${label} failed — ${e && e.message ? e.message : 'unknown error'}`, true, 5000); } finally { this.busy = false; }
  }

  async png({ transparent = false, carbon = false } = {}) {
    const sheets = this.sheets(carbon && this.app.doc.settings.carbon);
    const ui = this.app.ui;
    for (const s of sheets) {
      this.status(`Rendering sheet ${s.i + 1}${s.carbon ? ' (carbon)' : ''} at 300 DPI…`, true, 1800);
      const c = await this.renderSheet(s, DPI_SCALE, { transparent });
      this.status('Encoding PNG…', false);
      const blob = await canvasBlob(c, 'image/png');
      const r = await this.save(`${this.title()} — sheet ${s.i + 1}${s.carbon ? ' carbon' : ''}.png`, blob);
      if (r === false || r === null) return;
    }
  }

  async pdf({ carbon = false } = {}) {
    const ui = this.app.ui;
    this.status('Preparing PDF…', true, 1800);
    let jsPDF;
    try { jsPDF = await loadJsPdf(); } catch { this.status('Couldn’t load the PDF library — try PNG instead'); return; }
    const sheets = this.sheets(carbon && this.app.doc.settings.carbon);
    let pdf = null;
    for (const s of sheets) {
      this.status(`Rendering sheet ${s.i + 1}${s.carbon ? ' (carbon)' : ''}…`, true, 1500);
      const c = await this.renderSheet(s, DPI_SCALE);
      // JPEG has no transparency: punched holes would turn black, so show them as a light backing sheet.
      const cx = c.getContext('2d');
      cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalCompositeOperation = 'destination-over';
      cx.fillStyle = '#e9e5dd'; cx.fillRect(0, 0, c.width, c.height); cx.restore();
      const url = c.toDataURL('image/jpeg', 0.9);
      const fmt = [s.pg.w, s.pg.h];
      if (!pdf) pdf = new jsPDF({ unit: 'pt', format: fmt, orientation: 'portrait', compress: true });
      else pdf.addPage(fmt, 'portrait');
      pdf.addImage(url, 'JPEG', 0, 0, s.pg.w, s.pg.h, undefined, 'FAST');
    }
    this.status('Assembling PDF…', false);
    pdf.setProperties({ title: this.app.doc.title, creator: 'Platen' });
    await this.save(`${this.title()}.pdf`, pdf.output('arraybuffer'));
  }

  /**
   * A PDF of ready-made pages: each item resolves to { canvas, w, h } (page size in points).
   * Used by the ditto copies and the envelope.
   */
  async savePdfPages(filename, items, title) {
    let jsPDF;
    try { jsPDF = await loadJsPdf(); } catch { this.status('Couldn’t load the PDF library — try PNG instead'); return false; }
    let pdf = null;
    for (let i = 0; i < items.length; i++) {
      this.status(`Rendering page ${i + 1} of ${items.length}…`, true, 1500);
      const { canvas, w, h } = await items[i]();
      const url = canvas.toDataURL('image/jpeg', 0.88);
      const fmt = [w, h];
      const orient = w > h ? 'landscape' : 'portrait';
      if (!pdf) pdf = new jsPDF({ unit: 'pt', format: fmt, orientation: orient, compress: true });
      else pdf.addPage(fmt, orient);
      pdf.addImage(url, 'JPEG', 0, 0, w, h, undefined, 'FAST');
    }
    this.status('Assembling PDF…', false);
    pdf.setProperties({ title: title || this.app.doc.title, creator: 'Platen' });
    return this.save(filename, pdf.output('arraybuffer'));
  }

  async savePng(filename, canvas) {
    this.status('Encoding PNG…', false);
    return this.save(filename, await canvasBlob(canvas, 'image/png'));
  }

  text() { return docText(this.liveState()); }

  async txt() { await this.save(`${this.title()}.txt`, this.text() + '\n'); }

  backupJson() {
    const d = this.app.doc;
    return JSON.stringify({
      format: 'platen', v: d.v,
      doc: { id: d.id, title: d.title, created: d.created, updated: d.updated, v: d.v, seed: d.seed, settings: d.settings, machine: d.machine, base: d.base || 3, events: d.events.map(encodeEvent) },
    });
  }

  async backup() { await this.save(`${this.title()}.platen.json`, this.backupJson()); }

  async copyText() {
    try {
      await navigator.clipboard.writeText(this.text());
      this.app.ui.toast('Text copied');
    } catch {
      this.app.ui.toast('Copy was blocked here — select the text in the preview instead');
      this.textPreview();
    }
  }

  textPreview() {
    const pre = el('textarea', { class: 'textpreview', readonly: true, rows: '14', 'aria-label': 'Document text' });
    pre.value = this.text();
    this.app.dialogs.modal({ title: 'Document text', body: pre, wide: true, onOpen: () => pre.select() });
  }

  /** Full-size PNG previews as blob images (right-click → Save image). */
  async previewPng() {
    const app = this.app;
    const sheets = this.sheets(app.doc.settings.carbon);
    const list = el('div', { class: 'previews' }, el('p', { class: 'muted', text: 'Rendering…' }));
    const urls = [];
    const p = app.dialogs.modal({ title: 'Sheet images', body: list, wide: true });
    const scale = Math.min(DPI_SCALE, 2.5);
    list.replaceChildren(el('p', { class: 'muted', text: 'Right-click (or long-press) an image to save it.' }));
    for (const s of sheets) {
      const c = await this.renderSheet(s, scale);
      const b = await canvasBlob(c, 'image/png');
      const u = URL.createObjectURL(b);
      urls.push(u);
      list.append(el('figure', {}, el('img', { src: u, alt: `Sheet ${s.i + 1}${s.carbon ? ' carbon copy' : ''}` }), el('figcaption', { text: `Sheet ${s.i + 1}${s.carbon ? ' — carbon' : ''}` })));
    }
    await p;
    urls.forEach((u) => URL.revokeObjectURL(u));
  }
}

void escapeHtml; void MM;
