// Your files: the office around the typewriter. Five places a document can be —
// on the desk, in the filing cabinet, on the shelf (binders, and the books they become),
// in the letter tray, in the bin — each shown in its own material, and All of them as one
// list, newest first. The search box finds a word anywhere: in a title or on any sheet.
// Anything can be picked up and read through without putting it in the machine; the
// reader is also where you act on it.

import { el, fmtDateTime, hash32, mulberry32, makeCanvas, clamp } from '../util.js';
import { Derivation, livePages, isPunched, pageText } from '../model.js';
import { PageSurface } from '../render/page.js';
import { holeCircles } from '../render/fold.js';
import { placeOf, PLACE_NAMES, COVERS, BINDERS } from '../features/archive.js';
import { PAPERS } from '../profiles.js';

const S = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">${d}</svg>`;
const ICONS = {
  // Everything: a stack of sheets, squared up.
  all: S('<rect x="6" y="3.5" width="12.5" height="16" rx=".8"/><path d="M4 6.5v14.2a.8.8 0 0 0 .8.8H16"/><path d="M9 8h6.5M9 11h6.5M9 14h4.5"/>'),
  // Loose sheets, one askew.
  desk: S('<path d="M6.5 5.5h9l2.5 2.5v11.5H6.5z"/><path d="M4.2 8.3 11 4.6l.7 1.3" /><path d="M9 11h6.5M9 14h6.5M9 17h4"/>'),
  // A three-drawer cabinet, a label holder and a pull on each drawer.
  cabinet: S('<rect x="5" y="2.8" width="14" height="18.4" rx="1"/><path d="M5 8.9h14M5 15h14"/><path d="M10 6h4M10 12h4M10 18h4"/><path d="M10.6 4.6h2.8"/>'),
  // Spines on a shelf: two binders with finger rings and a book leaning.
  shelf: S('<path d="M2.8 20.2h18.4"/><rect x="4.4" y="5.2" width="4.2" height="15"/><rect x="9.2" y="7" width="4.2" height="13.2"/><circle cx="6.5" cy="16.6" r=".9"/><circle cx="11.3" cy="16.8" r=".9"/><path d="M15.6 20.2 17 7.4l3.4.5-1.4 12.3"/>'),
  // A letter tray with an envelope in it.
  tray: S('<path d="M3 14.5h4.2l1.4 2.4h6.8l1.4-2.4H21v4.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><rect x="6" y="5.5" width="12" height="8" rx=".6"/><path d="M6.2 6 12 10.2 17.8 6"/>'),
  // A wastepaper basket with a ball of paper in it.
  bin: S('<path d="M5 8h14l-1.5 12.2a1 1 0 0 1-1 .8h-9a1 1 0 0 1-1-.8z"/><path d="M8.4 11.5l.6 6.5M12 11.5v6.5M15.6 11.5l-.6 6.5"/><path d="M9.6 6.8c-.3-1.8 1.3-3.3 3-2.9 1.4.3 2.6 1.4 2.1 2.9"/>'),
};
const PLACES = ['all', 'desk', 'cabinet', 'shelf', 'tray', 'bin'];
const TAB_NAMES = { all: 'All', ...PLACE_NAMES };
const SEARCH_ICON = S('<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>');
const EMPTY = {
  all: 'Nothing here yet. What you type is kept as you go.',
  desk: 'Nothing else on the desk.',
  cabinet: 'The cabinet is empty. Put a document away with “File it” and it gets a folder here.',
  shelf: 'No binders yet. Put a document in a binder and the punch makes its holes; bind a binder and it becomes a book.',
  tray: 'No letters. Seal one in an envelope with the envelope on the tool rail and it waits here.',
  bin: 'The bin is empty.',
};

const svgSpan = (cls, svg) => { const s = el('span', { class: cls }); s.innerHTML = svg; return s; };

/** Three dots struck one after another, the way a typist marks time: something's being done. */
export const typedDots = () => el('span', { class: 'typed-dots', 'aria-hidden': 'true' }, el('i', { text: '.' }), el('i', { text: '.' }), el('i', { text: '.' }));

/**
 * A button's action. If it takes more than a moment (saved documents can be slow to fetch and
 * write back), the button says what's happening, with the dots, and can't be pressed twice.
 */
function act(btn, fn, busy) {
  if (btn.disabled) return undefined;
  const r = fn();
  if (!busy) return r; // it asks something first (a dialog): nothing to wait on here
  if (!r || typeof r.then !== 'function') return r;
  const was = [...btn.childNodes];
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  let shown = false;
  const t = setTimeout(() => {
    if (!btn.isConnected) return;
    shown = true;
    btn.classList.add('busy');
    btn.replaceChildren(el('span', { text: busy }), typedDots());
  }, 120);
  return r.catch(() => {}).finally(() => {
    clearTimeout(t);
    if (shown) btn.replaceChildren(...was);
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    btn.classList.remove('busy');
  });
}

/** A small button whose action may take a moment; `busy` says what's happening meanwhile (none: it asks first). */
const button = (label, fn, cls = '', busy) => {
  const b = el('button', { class: `btn small ${cls}`, type: 'button' }, label);
  b.addEventListener('click', () => act(b, fn, busy));
  return b;
};

/**
 * Thrown away: it crumples up into a ball, which sits there rocking until it's gone (and if it
 * didn't go, the sheet smooths out again). `px`: the ball's size.
 */
const crumpling = (target, fn, px = 84) => () => {
  let ball = null;
  if (target) {
    target.classList.add('crumpling');
    const dev = Math.round(px * Math.min(2, devicePixelRatio || 1));
    ball = paperBall((Math.random() * 4294967296) >>> 0, dev);
    ball.classList.add('crumple-ball');
    ball.style.width = ball.style.height = `${px}px`;
    ball.setAttribute('aria-hidden', 'true');
    target.append(ball);
  }
  const r = fn();
  return Promise.resolve(r).finally(() => { target?.classList.remove('crumpling'); ball?.remove(); });
};
const sheetsText = (n) => `${n || 1} ${n === 1 || !n ? 'sheet' : 'sheets'}`;
const dayText = (t) => (t ? fmtDateTime(t) : '');

export class Files {
  constructor(app) {
    this.app = app;
    this.isOpen = false;
    this.place = 'desk';
    this.thumbs = new Map();
    this.tabs = new Map();
    this.closeBtn = el('button', { class: 'btn icon files-close', type: 'button', 'aria-label': 'Close your files (Esc)', onclick: () => this.close() }, '✕');
    const nav = el('div', { class: 'files-places', role: 'tablist', 'aria-label': 'Places' });
    for (const p of PLACES) {
      const count = el('span', { class: 'fp-count' });
      const b = el('button', { class: 'fp', type: 'button', role: 'tab', 'aria-selected': 'false', 'data-place': p, onclick: () => this.show(p) },
        svgSpan('fp-icon', ICONS[p]), el('span', { class: 'fp-name', text: TAB_NAMES[p] }), count);
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const i = (PLACES.indexOf(p) + (e.key === 'ArrowRight' ? 1 : -1) + PLACES.length) % PLACES.length;
        this.show(PLACES[i]);
        this.tabs.get(PLACES[i]).btn.focus();
      });
      this.tabs.set(p, { btn: b, count });
      nav.append(b);
    }
    // Search: titles and every sheet, as you type.
    this.query = '';
    this.q = el('input', { type: 'search', class: 'files-q', placeholder: 'Search your files', 'aria-label': 'Search your files: titles and everything typed',
      autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search' });
    let qt = 0;
    this.q.addEventListener('input', () => {
      clearTimeout(qt);
      qt = setTimeout(() => this.setQuery(this.q.value), 110);
    });
    this.q.addEventListener('keydown', (e) => {
      // Down from the box: into the results.
      if (e.key === 'ArrowDown' || (e.key === 'Enter' && this.query)) { e.preventDefault(); this.body.querySelector('[data-id]')?.focus(); }
    });
    const find = el('label', { class: 'files-find' }, svgSpan('ff-icon', SEARCH_ICON), this.q);
    this.body = el('div', { class: 'files-body', role: 'tabpanel' });
    this.root = el('div', { id: 'files', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Your files', hidden: true },
      el('div', { class: 'files-room' },
        el('div', { class: 'files-head' }, el('h2', { text: 'Your files' }), nav, find, this.closeBtn),
        this.body));
    document.querySelector('#ui').append(this.root);
    this.root.addEventListener('pointerdown', (e) => { if (e.target === this.root) this.close(); });
    this.reader = new Reader(app, this);
    app.archive.onChange(() => { if (this.isOpen) this.render(); });
  }

  /** Open on the search box (Ctrl+F), with q in it if given. */
  find(q) {
    if (!this.isOpen) this.open(this.place);
    if (this.reader.isOpen) this.reader.close(true);
    if (q != null) { this.q.value = q; this.setQuery(q); }
    this.q.focus();
    this.q.select();
  }

  setQuery(q) {
    q = q.trim();
    if (q === this.query) return;
    this.query = q;
    if (!q) this.app.search.cancel();
    this.render();
  }

  /** A letter typed with nothing focused goes into the search box (a key the room doesn't use). */
  takeKey(e) {
    if (!this.isOpen || this.reader.isOpen || this.app.dialogs.open || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (document.activeElement === this.q || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return false;
    if (e.key === '/') { e.preventDefault(); this.q.focus(); return true; }
    if ([...e.key].length !== 1 || e.key === ' ') return false;
    this.q.focus(); // the letter lands in the box
    return true;
  }

  open(place = this.place, focusId) {
    const app = this.app;
    if (app.menu?.isOpen) app.menu.close();
    if (app.props?.held) app.props.putDown(true);
    this.isOpen = true;
    this.root.hidden = false;
    document.body.classList.add('files-open');
    requestAnimationFrame(() => this.root.classList.add('in'));
    app.audio.ensure();
    this.show(place, focusId);
    if (place === 'cabinet') app.audio.drawer?.(true);
  }

  close() {
    if (!this.isOpen) return;
    this.reader.close(true);
    this.isOpen = false;
    this.root.classList.remove('in');
    document.body.classList.remove('files-open');
    setTimeout(() => { if (!this.isOpen) this.root.hidden = true; }, 220);
    this.app.input.focus();
  }

  toggle(place) { if (this.isOpen) this.close(); else this.open(place); }

  /** Esc: the reader first, then the search, then the room. */
  escape() {
    if (this.reader.isOpen) this.reader.close();
    else if (this.query || this.q.value) { this.q.value = ''; this.setQuery(''); this.q.focus(); }
    else this.close();
  }

  show(place, focusId) {
    if (place !== this.place && place === 'cabinet' && this.isOpen) this.app.audio.drawer?.(true);
    this.place = place;
    // A place picked: the search steps aside.
    if (this.query) { this.q.value = ''; this.query = ''; this.app.search.cancel(); }
    this.render(focusId);
  }

  counts() {
    const A = this.app.archive;
    return { all: A.all().filter((d) => placeOf(d) !== 'bin').length, desk: A.in('desk').length, cabinet: A.in('cabinet').length, shelf: A.in('shelf').length, tray: A.in('tray').length, bin: A.in('bin').length + A.binnedSheets().length };
  }

  render(focusId) {
    const c = this.counts();
    // Something went in the bin: it rocks as it lands.
    if (this.lastBin != null && c.bin > this.lastBin && !this.app.reducedMotion) {
      const bt = this.tabs.get('bin').btn;
      bt.classList.remove('bump'); void bt.offsetWidth; bt.classList.add('bump');
    }
    this.lastBin = c.bin;
    for (const [p, t] of this.tabs) {
      t.count.textContent = c[p] ? String(c[p]) : '';
      t.btn.setAttribute('aria-selected', String(!this.query && p === this.place));
    }
    if (this.query) { this.renderSearch(); return; }
    const f = { all: () => this.renderAll(), desk: () => this.renderDesk(), cabinet: () => this.renderCabinet(), shelf: () => this.renderShelf(), tray: () => this.renderTray(), bin: () => this.renderBin() }[this.place];
    this.body.className = `files-body at-${this.place}`;
    this.body.replaceChildren(...f());
    if (focusId) requestAnimationFrame(() => this.body.querySelector(`[data-id="${focusId}"]`)?.focus());
  }

  // ── all of them, and what a search finds ────────────────────────────
  /** Where a document is, in a few words. */
  whereText(d) {
    if (d.id === this.app.doc.id && placeOf(d) === 'desk') return 'In the machine';
    return {
      desk: 'On the desk', cabinet: 'In the filing cabinet',
      shelf: d.archive?.kind === 'book' ? 'A book on the shelf' : 'In a binder on the shelf',
      tray: 'Sealed in the letter tray', bin: 'In the bin',
    }[placeOf(d)];
  }

  renderAll() {
    const docs = this.app.archive.all().filter((d) => placeOf(d) !== 'bin').sort((a, b) => (b.open ? 1 : 0) - (a.open ? 1 : 0) || (b.updated || 0) - (a.updated || 0));
    if (!docs.length) return [this.empty('all')];
    return [el('ul', { class: 'flist', 'aria-label': 'All your documents, newest first' }, ...docs.map((d) => this.docRow(d)))];
  }

  renderSearch() {
    const q = this.query;
    this.body.className = 'files-body at-all searching';
    const status = el('p', { class: 'fl-status', role: 'status', 'aria-live': 'polite' }, 'Looking', typedDots());
    const list = el('ul', { class: 'flist', 'aria-label': `Found for “${q}”` });
    this.body.replaceChildren(status, list);
    this.app.search.run(q, (results, left) => {
      if (this.query !== q || !this.isOpen) return;
      const focused = document.activeElement?.closest?.('.flist [data-id]')?.dataset.id;
      list.replaceChildren(...results.map((m) => this.docRow(m.entry, m)));
      if (focused) list.querySelector(`[data-id="${focused}"]`)?.focus({ preventScroll: true });
      const n = results.length;
      const found = n ? `${n} ${n === 1 ? 'document' : 'documents'}` : `Nothing in your files has “${q}” in it`;
      if (left) status.replaceChildren(`${found} so far, still reading ${left} more`, typedDots());
      else status.textContent = n ? found : `${found}.`;
    });
  }

  /** One document as a row of the list: open it to read; the ⋯ has the rest. With a search, what matched. */
  docRow(d, m) {
    const app = this.app, inBin = placeOf(d) === 'bin';
    const marked = (segs) => segs.map((s) => (s.hit ? el('mark', { text: s.text }) : s.text));
    const lines = [
      el('span', { class: 'fl-title' }, ...(m ? marked(m.title) : [d.title || 'Untitled'])),
      el('span', { class: 'fl-meta', text: `${this.whereText(d)}. ${sheetsText(d.pages)}, ${(d.words || 0).toLocaleString('en-GB')} words, ${dayText(d.updated)}` }),
    ];
    const sh = m?.sheet;
    if (sh) {
      const label = sh.bin ? 'A sheet in the bin' : (d.pages || 1) > 1 ? `Sheet ${sh.n}` : '';
      lines.push(el('span', { class: 'fl-snip' },
        label ? el('span', { class: 'fl-sheet', text: label }) : null,
        el('span', { class: 'typed' }, sh.cutStart ? '…' : '', ...marked(sh.segs), sh.cutEnd ? '…' : '')));
      if (m.more) lines.push(el('span', { class: 'fl-more', text: `And on ${m.more} more ${m.more === 1 ? 'sheet' : 'sheets'}` }));
    }
    // A sheet that's been thrown away opens on its own, as it does from the bin.
    const read = () => (sh?.bin && !inBin ? this.reader.open(d, { sheet: sh.p }) : this.reader.open(d, { at: sh?.p }));
    const openBtn = el('button', { class: 'fl-open', type: 'button', 'data-id': d.id, 'aria-label': `Read “${d.title || 'Untitled'}”${sh ? `, ${sh.bin ? 'the sheet in the bin' : `at sheet ${sh.n}`}` : ''}`, onclick: read },
      this.thumbImg(d, 'fl-thumb'), el('span', { class: 'fl-text' }, ...lines));
    const li = el('li', { class: `fl-item${inBin ? ' in-bin' : ''}` });
    // (The ball a thrown-away row crumples into goes where its picture was.)
    const actions = el('div', { class: 'fl-actions', hidden: true },
      ...(inBin
        ? [button('Fish it out', async () => { await app.archive.fishOut(d.id); app.ui.toast('Fished out, crumpled. The iron on the tool rail flattens it.', { ms: 3600 }); }, '', 'Fishing it out')]
        : [button('Rename', () => app.renameDoc(d.id)), button('Make a copy', () => app.duplicateDoc(d.id), '', 'Copying'),
          button('Throw it away', crumpling(openBtn, () => app.deleteDoc(d.id), 36), 'danger', 'Throwing it away')]));
    const more = el('button', { class: 'btn icon fl-more-btn', type: 'button', 'aria-label': `More for “${d.title || 'Untitled'}”`, 'aria-expanded': 'false',
      onclick: () => { actions.hidden = !actions.hidden; more.setAttribute('aria-expanded', String(!actions.hidden)); } }, '⋯');
    li.append(el('div', { class: 'fl-row' }, openBtn, more), actions);
    return li;
  }

  /** The first sheet's picture, from the saved document (the open one's is current). */
  thumbImg(d, cls = 'f-thumb') {
    const img = el('img', { class: cls, alt: '', draggable: 'false' });
    const set = (t) => { if (typeof t === 'string' && t.startsWith('data:image/')) img.src = t; };
    if (d.id === this.app.doc.id) set(this.app.doc.thumb);
    else if (this.thumbs.has(d.id)) set(this.thumbs.get(d.id));
    else this.app.store.getMeta(d.id).then((m) => { this.thumbs.set(d.id, m?.thumb || null); set(m?.thumb); });
    return img;
  }

  empty(place) { return el('p', { class: 'files-empty', text: EMPTY[place] }); }

  // ── on the desk ─────────────────────────────────────────────────────
  renderDesk() {
    const app = this.app, A = app.archive;
    const cur = { ...app.store.index.docs[app.doc.id], id: app.doc.id, title: app.doc.title, archive: app.doc.archive };
    const kind = cur.archive?.kind;
    const binder = kind === 'binder';
    const act = button;
    const sheet = el('button', { class: 'md-sheet', type: 'button', 'data-id': cur.id, 'aria-label': `Read “${cur.title}”`, onclick: () => this.reader.open(cur) }, this.thumbImg(cur, 'md-thumb'));
    const inMachine = el('section', { class: 'machine-doc', 'aria-label': 'In the machine' },
      sheet,
      el('div', { class: 'md-text' },
        el('p', { class: 'md-where', text: 'In the machine' }),
        el('h3', { class: 'md-title', text: cur.title || 'Untitled' }),
        el('p', { class: 'md-meta', text: `${sheetsText(cur.pages)}, ${(cur.words || 0).toLocaleString('en-GB')} words` }),
        el('div', { class: 'md-actions' },
          act('File it', () => this.put(cur.id, 'cabinet'), '', 'Filing it'),
          binder ? act('Back in its binder', () => this.put(cur.id, 'binder', cur.archive?.cover), '', 'Punching') : act('Put it in a binder', () => this.binderDialog(cur)),
          act('Seal it in an envelope', () => { this.close(); app.post.envelope(); }),
          ...this.throwButtons(cur.id, app.state, app.viewPage, act, sheet))));
    const others = A.in('desk').filter((d) => d.id !== app.doc.id);
    const rng = mulberry32(7);
    const loose = el('div', { class: 'loose' }, ...others.map((d) => {
      const b = el('button', { class: 'loose-sheet', type: 'button', 'data-id': d.id, 'aria-label': `Read “${d.title}”`, onclick: () => this.reader.open(d) },
        this.thumbImg(d), el('span', { class: 'ls-title', text: d.title || 'Untitled' }),
        el('span', { class: 'ls-meta', text: `${sheetsText(d.pages)}, ${dayText(d.updated)}` }));
      b.style.setProperty('--tilt', `${((rng() - 0.5) * 5).toFixed(2)}deg`);
      return b;
    }));
    return [inMachine, el('h3', { class: 'files-sub', text: 'Also on the desk' }), others.length ? loose : this.empty('desk')];
  }

  // ── the filing cabinet ──────────────────────────────────────────────
  renderCabinet() {
    const docs = this.app.archive.in('cabinet').sort((a, b) => (a.title || '').localeCompare(b.title || '', 'en', { numeric: true }));
    if (!docs.length) return [this.empty('cabinet')];
    // Looking down into the open drawer: folders one behind another, tabs staggered.
    const drawer = el('div', { class: 'drawer' }, ...docs.map((d, i) => {
      const meta = `${sheetsText(d.pages)}, filed ${dayText(d.archive?.at)}`;
      const f = el('button', { class: `folder tab-${i % 3}`, type: 'button', 'data-id': d.id, title: meta, 'aria-label': `Open the folder “${d.title}”, ${meta}`, onclick: () => this.reader.open(d) },
        el('span', { class: 'folder-tab' }, el('span', { class: 'typed', text: d.title || 'Untitled' })),
        el('span', { class: 'folder-body' }));
      f.style.zIndex = String(i + 1); // nearer folders, lower down, hide the bottoms of those behind
      return f;
    }), el('div', { class: 'drawer-front', 'aria-hidden': 'true' }, el('span', { class: 'drawer-label' }, el('span', { text: 'A–Z' })), el('span', { class: 'drawer-pull' })));
    return [drawer];
  }

  // ── the shelf ───────────────────────────────────────────────────────
  renderShelf() {
    const docs = this.app.archive.in('shelf').sort((a, b) => (a.archive?.at || 0) - (b.archive?.at || 0));
    if (!docs.length) return [this.empty('shelf')];
    const spines = docs.map((d) => {
      const book = d.archive?.kind === 'book';
      const n = d.pages || 1;
      const w = book ? clamp(26 + n * 2.2, 30, 70) : clamp(44 + n * 0.8, 50, 76);
      const label = book ? (d.archive?.spine || d.title || 'Untitled') : (d.title || 'Untitled');
      const b = el('button', { class: `spine ${book ? 'book' : 'binder'}`, type: 'button', 'data-id': d.id, 'aria-label': `${book ? 'The book' : 'The binder'} “${label}”`, onclick: () => this.reader.open(d) });
      b.style.width = `${w}px`;
      if (book) {
        const C = COVERS[d.archive?.cover] || COVERS.oxblood;
        b.style.setProperty('--cloth', C.cloth); b.style.setProperty('--gilt', C.ink);
        b.append(el('span', { class: 'band top' }), el('span', { class: 'spine-title', text: label }), el('span', { class: 'band bottom' }));
      } else {
        const B = BINDERS[d.archive?.cover] || BINDERS.marbled;
        b.style.setProperty('--board', B.board);
        b.classList.toggle('marbled', (d.archive?.cover || 'marbled') === 'marbled');
        b.append(el('span', { class: 'spine-window' }, el('span', { class: 'typed', text: label })), el('span', { class: 'spine-ring' }));
      }
      return b;
    });
    return [el('div', { class: 'shelf' }, el('div', { class: 'shelf-row' }, ...spines), el('div', { class: 'shelf-plank', 'aria-hidden': 'true' }))];
  }

  // ── the letter tray ─────────────────────────────────────────────────
  renderTray() {
    const docs = this.app.archive.in('tray').sort((a, b) => (b.archive?.env?.t || 0) - (a.archive?.env?.t || 0));
    if (!docs.length) return [this.empty('tray')];
    const rng = mulberry32(3);
    return [el('div', { class: 'tray' }, ...docs.map((d) => {
      const env = d.archive?.env || {};
      const fig = el('span', { class: 'env-face' });
      this.later(() => { if (fig.isConnected) fig.append(this.envelopeCanvas(d)); });
      const b = el('button', { class: 'tray-env', type: 'button', 'data-id': d.id, 'aria-label': `Letter “${d.title}”${env.to ? `, to ${env.to.split('\n')[0]}` : ''}`, onclick: () => this.reader.open(d) },
        fig, el('span', { class: 'env-cap' }, el('span', { class: 'ls-title', text: d.title || 'Untitled' }), el('span', { class: 'ls-meta', text: `Sealed ${dayText(env.t)}` })));
      b.style.setProperty('--tilt', `${((rng() - 0.5) * 3).toFixed(2)}deg`);
      return b;
    }))];
  }

  /** Work spread over frames, a couple of items each, so a full tray doesn't stall the first paint. */
  later(fn) {
    (this.queue ||= []).push(fn);
    if (this.queued) return;
    this.queued = true;
    const run = () => {
      const t0 = performance.now();
      while (this.queue.length && performance.now() - t0 < 10) this.queue.shift()();
      if (this.queue.length) requestAnimationFrame(run); else this.queued = false;
    };
    requestAnimationFrame(run);
  }

  envelopeCanvas(d) {
    const env = d.archive?.env || {};
    const key = `${d.id}|${env.t}`;
    this.envCache ||= new Map();
    let url = this.envCache.get(key);
    if (!url) {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const { canvas } = this.app.post.renderEnvelope({ size: env.size || 'A4' }, 0.62 * dpr, { to: env.to, from: env.from, town: env.town, seed: hash32(d.id) });
      url = canvas.toDataURL('image/jpeg', 0.86);
      this.envCache.set(key, url);
    }
    return el('img', { src: url, alt: '' });
  }

  // ── the bin ─────────────────────────────────────────────────────────
  renderBin() {
    const A = this.app.archive;
    const docs = A.in('bin'), sheets = A.binnedSheets();
    if (!docs.length && !sheets.length) return [this.empty('bin')];
    const balls = [
      ...docs.map((d) => this.ball(d.id, 1 + Math.min(d.pages || 1, 8) * 0.08, d.title || 'Untitled', sheetsText(d.pages), () => this.reader.open(d))),
      ...sheets.map((s) => this.ball(`${s.doc.id}:${s.page}`, 0.86, s.doc.title || 'Untitled', `One sheet, ${dayText(s.t)}`, () => this.reader.open(s.doc, { sheet: s.page }))),
    ];
    const basket = el('div', { class: 'basket' }, ...balls);
    const empty = el('button', { class: 'btn small danger', type: 'button' }, 'Empty the bin');
    empty.addEventListener('click', () => this.emptyBin(basket, empty));
    return [basket, el('div', { class: 'bin-foot' }, el('p', { class: 'files-note', text: 'Fish anything out and it comes back crumpled; the iron on the tool rail flattens it again. Emptying the bin deletes it for good.' }), empty)];
  }

  ball(key, size, title, meta, onclick) {
    const px = Math.round(78 * size);
    const dev = Math.round(px * Math.min(2, devicePixelRatio || 1));
    this.balls ||= new Map();
    const ck = `${key}|${dev}`;
    if (!this.balls.has(ck)) this.balls.set(ck, paperBall(hash32(key), dev));
    const src = this.balls.get(ck);
    const c = makeCanvas(src.width, src.height);
    c.getContext('2d').drawImage(src, 0, 0);
    c.style.width = c.style.height = `${px}px`;
    return el('button', { class: 'ball', type: 'button', 'data-id': key, 'aria-label': `Read “${title}”`, onclick }, c,
      el('span', { class: 'ls-title', text: title }), el('span', { class: 'ls-meta', text: meta }));
  }

  async emptyBin(basket, btn) {
    const app = this.app;
    const n = this.counts().bin;
    if (btn?.disabled) return;
    const ok = await app.dialogs.confirm('Empty the bin?', `${n === 1 ? 'The one thing' : `All ${n} things`} in it will be gone for good.`, 'Empty the bin', true);
    if (!ok) return;
    if (btn?.isConnected) { btn.disabled = true; btn.classList.add('busy'); btn.replaceChildren(el('span', { text: 'Emptying the bin' }), typedDots()); }
    app.audio.crumple();
    basket?.classList.add('emptying');
    await app.archive.emptyBin();
    app.ui.toast('The bin is empty', { ms: 2400 });
  }

  /**
   * One sheet, or the whole document. With a single sheet there's only the one choice.
   * `page` is the sheet in view (its index in the document).
   */
  throwButtons(id, S, page, act, target) {
    const live = livePages(S);
    const all = act(live.length < 2 ? 'Throw it away' : 'Throw it all away', crumpling(target, () => this.put(id, 'bin')), 'danger', 'Throwing it away');
    if (live.length < 2) return [all];
    const n = live.find((p) => p.i === page)?.n ?? 1;
    return [act(`Throw sheet ${n} away`, crumpling(target, () => this.throwSheet(id, page, n)), 'danger', 'Throwing it away'), all];
  }

  async throwSheet(id, page, n) {
    const app = this.app;
    app.audio.crumple();
    await app.archive.throwSheet(id, page);
    if (id !== app.doc.id) app.ui.toast(`Sheet ${n} is in the bin`, { action: 'Fish it out', ms: 8000, onAction: () => app.archive.fishSheet(id, page) });
    if (this.reader.isOpen) await this.reader.reopen();
    else this.render();
  }

  // ── putting things away ─────────────────────────────────────────────
  async put(id, where, cover) {
    const app = this.app, A = app.archive;
    const title = (id === app.doc.id ? app.doc.title : app.store.index.docs[id]?.title) || 'Untitled';
    if (where === 'cabinet') { app.audio.drawer?.(false); await A.fileAway(id); app.ui.toast(`“${title}” is filed in the cabinet`, { ms: 2600 }); }
    else if (where === 'binder') { app.audio.punch?.(); await A.intoBinder(id, cover); app.ui.toast(`Punched and on the shelf in a binder`, { ms: 2600 }); }
    else if (where === 'bin') { app.audio.crumple(); await A.throwAway(id); app.ui.toast(`“${title}” is in the bin`, { action: 'Fish it out', ms: 8000, onAction: () => A.fishOut(id) }); }
    this.reader.close(true);
    this.render();
  }

  /** Into a binder: choose its boards. */
  async binderDialog(d) {
    const app = this.app;
    let pick = 'marbled';
    const opts = Object.entries(BINDERS).map(([id, B]) => {
      const b = el('button', { class: `swatch binder-swatch${id === 'marbled' ? ' marbled' : ''}`, type: 'button', 'aria-pressed': String(id === pick), title: B.name, 'aria-label': B.name, onclick: () => { pick = id; opts.forEach((o) => o.setAttribute('aria-pressed', String(o === b))); } });
      b.style.setProperty('--board', B.board);
      return b;
    });
    const notebook = d.id === app.doc.id && livePages(app.state).every(({ pg }) => PAPERS[pg.paper]?.holes);
    const body = el('div', { class: 'swatch-pick' },
      el('p', { class: 'dialog-text', text: notebook ? 'Notebook paper comes punched, so it goes straight in.' : 'The punch makes two holes down the left side of every sheet (three on Letter paper). They stay.' }),
      el('div', { class: 'swatches', role: 'group', 'aria-label': 'Binder' }, ...opts));
    const v = await app.dialogs.modal({ title: 'Put it in a binder', body, buttons: [{ label: 'Cancel', value: null }, { label: notebook ? 'Put it in' : 'Punch it and put it in', value: 'go', primary: true }] });
    if (v) await this.put(d.id, 'binder', pick);
  }

  /** A binder becomes a book: choose the cloth and what's on the spine. */
  async bindDialog(d) {
    const app = this.app;
    let pick = 'oxblood';
    const opts = Object.entries(COVERS).map(([id, C]) => {
      const b = el('button', { class: 'swatch', type: 'button', 'aria-pressed': String(id === pick), title: C.name, 'aria-label': C.name, onclick: () => { pick = id; opts.forEach((o) => o.setAttribute('aria-pressed', String(o === b))); } });
      b.style.setProperty('--board', C.cloth);
      return b;
    });
    const spine = el('input', { type: 'text', maxlength: '60', 'aria-label': 'Title on the spine' });
    spine.value = d.title || '';
    const body = el('div', { class: 'swatch-pick' },
      el('p', { class: 'dialog-text', text: 'A bound book is for reading: its pages turn, but nothing more gets typed in it. You can always make a copy to type on.' }),
      el('div', { class: 'swatches', role: 'group', 'aria-label': 'Cloth' }, ...opts),
      el('label', { class: 'field' }, el('span', { text: 'Title on the spine' }), spine));
    const v = await app.dialogs.modal({ title: 'Bind it as a book', body, buttons: [{ label: 'Cancel', value: null }, { label: 'Bind it', value: 'go', primary: true }] });
    if (!v) return false;
    await app.archive.bind(d.id, pick, spine.value.trim());
    app.ui.toast('Bound. It’s on the shelf.', { ms: 2600 });
    return true;
  }
}

/** A sheet balled up, drawn from above: a lumpy outline, facets catching the light, crease lines. */
function paperBall(seed, px) {
  const c = makeCanvas(px, px);
  const g = c.getContext('2d');
  const rng = mulberry32(seed);
  const R = px * 0.42, cx = px / 2, cy = px / 2;
  const n = 16;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (rng() - 0.5) * 0.25;
    const r = R * (0.82 + rng() * 0.22);
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = px * 0.08; g.shadowOffsetY = px * 0.05;
  g.fillStyle = '#e9e2d2';
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill();
  g.restore();
  g.save();
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.clip();
  // Facets fanning from points inside the ball.
  const inner = Array.from({ length: 7 }, () => [cx + (rng() - 0.5) * R * 1.1, cy + (rng() - 0.5) * R * 1.1]);
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % n], [qx, qy] = inner[i % inner.length];
    const lit = ((ax + bx) / 2 - cx) * -0.6 + ((ay + by) / 2 - cy) * -0.8;
    const v = clamp(lit / R, -1, 1);
    g.fillStyle = v > 0 ? `rgba(255,253,246,${(0.25 + v * 0.45).toFixed(2)})` : `rgba(96,84,62,${(0.12 - v * 0.38).toFixed(2)})`;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(qx, qy); g.closePath(); g.fill();
  }
  for (let i = 0; i < inner.length; i++) {
    const [ax, ay] = inner[i], [bx, by] = inner[(i + 2) % inner.length];
    g.fillStyle = `rgba(${rng() < 0.5 ? '96,84,62,0.16' : '255,253,246,0.3'})`;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(cx + (rng() - 0.5) * R, cy + (rng() - 0.5) * R); g.closePath(); g.fill();
  }
  // Crease lines and a few strokes of type showing on the outside.
  g.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    const [ax, ay] = inner[i % inner.length], p = pts[Math.floor(rng() * n)];
    g.strokeStyle = `rgba(80,68,48,${(0.18 + rng() * 0.25).toFixed(2)})`;
    g.lineWidth = px * 0.006;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(p[0], p[1]); g.stroke();
  }
  g.strokeStyle = 'rgba(40,36,32,0.32)';
  g.lineWidth = px * 0.012;
  for (let i = 0; i < 5; i++) {
    const x = cx + (rng() - 0.5) * R * 1.2, y = cy + (rng() - 0.5) * R * 1.2, a = (rng() - 0.5) * 1.6, l = R * (0.15 + rng() * 0.25);
    g.setLineDash([px * 0.012, px * 0.01]);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  g.restore();
  return c;
}

// ── the reader ─────────────────────────────────────────────────────────

/**
 * Picks a document up and lets you read it through, sheet by sheet; a book opens to
 * spreads and its pages turn. Everything you can do with the document is here too.
 */
class Reader {
  constructor(app, files) {
    this.app = app;
    this.files = files;
    this.isOpen = false;
    this.titleEl = el('h3', { class: 'rd-title' });
    this.whereEl = el('p', { class: 'rd-where' });
    this.actionsEl = el('div', { class: 'rd-actions' });
    this.stage = el('div', { class: 'rd-stage' });
    this.prevBtn = el('button', { class: 'btn icon rd-turn', type: 'button', 'aria-label': 'Previous', onclick: () => this.go(-1) }, '‹');
    this.nextBtn = el('button', { class: 'btn icon rd-turn', type: 'button', 'aria-label': 'Next', onclick: () => this.go(1) }, '›');
    this.countEl = el('span', { class: 'rd-count', 'aria-live': 'polite' });
    this.root = el('div', { class: 'reader', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Reader', hidden: true },
      el('div', { class: 'rd-head' },
        el('div', { class: 'rd-text' }, this.titleEl, this.whereEl),
        this.actionsEl,
        el('button', { class: 'btn icon', type: 'button', 'aria-label': 'Put it down (Esc)', onclick: () => this.close() }, '✕')),
      this.stage,
      el('div', { class: 'rd-foot' }, this.prevBtn, this.countEl, this.nextBtn));
    files.root.append(this.root);
    // Arrows turn the pages whenever the reader is up, wherever focus has landed (a closed dialog
    // can leave it anywhere), unless a dialog or a text field has it.
    document.addEventListener('keydown', (e) => {
      if (!this.isOpen || app.dialogs.open || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
      const d = e.key === 'ArrowRight' || e.key === 'PageDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      this.go(d);
    }, true);
    addEventListener('resize', () => { if (this.isOpen) this.layout(); });
  }

  async open(entry, { sheet, at } = {}) {
    const app = this.app;
    this.entry = entry;
    this.sheetOnly = sheet;
    this.isOpen = true;
    this.root.hidden = false;
    this.titleEl.textContent = entry.title || 'Untitled';
    this.whereEl.textContent = '';
    this.actionsEl.replaceChildren();
    this.stage.replaceChildren(el('p', { class: 'rd-loading' }, 'Picking it up', typedDots()));
    this.cache = new Map();
    const doc = entry.id === app.doc.id ? app.doc : await app.store.loadDoc(entry.id).catch(() => null);
    if (!this.isOpen || this.entry !== entry) return;
    if (!doc) { this.stage.replaceChildren(el('p', { class: 'rd-loading', text: 'Couldn’t open that document.' })); return; }
    this.doc = doc;
    const S = doc === app.doc ? app.state : new Derivation(doc).state;
    this.state = S;
    this.pages = sheet != null ? [S.pages[sheet]].filter(Boolean) : livePages(S).map(({ pg }) => pg);
    this.place = sheet != null ? 'bin' : placeOf(doc);
    this.book = this.place === 'shelf' && doc.archive?.kind === 'book';
    this.binder = this.place === 'shelf' && doc.archive?.kind === 'binder';
    this.i = this.book ? -1 : 0; // a book starts closed
    // Straight to a sheet (from a search): in a book, the spread it's on.
    const k = at != null ? this.pages.findIndex((pg) => pg.idx === at) : -1;
    if (k > 0 || (k === 0 && this.book)) this.i = this.book ? Math.floor((k + 1) / 2) : k;
    this.renderHead();
    this.layout();
    requestAnimationFrame(() => this.nextBtn.focus({ preventScroll: true }));
  }

  /** The same document again, after one of its sheets went in the bin: stay near where you were. */
  async reopen() {
    const entry = this.entry, i = this.i;
    if (!entry) return;
    await this.open(entry);
    if (!this.pages?.length) { this.close(true); this.files.render(); return; }
    this.i = clamp(i, this.book ? -1 : 0, this.pages.length - 1);
    this.renderHead();
    this.layout();
  }

  close(quiet) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.hidden = true;
    this.entry = this.doc = null;
    this.stage.replaceChildren();
    if (!quiet) this.files.body.querySelector('[data-id]')?.focus?.({ preventScroll: true });
  }

  renderHead() {
    const app = this.app, d = this.doc, F = this.files, A = app.archive, id = d.id;
    const a = d.archive || {};
    const b = button;
    const where = {
      desk: d === app.doc ? 'In the machine' : 'On the desk',
      cabinet: `In the filing cabinet, filed ${dayText(a.at)}`,
      shelf: a.kind === 'book' ? `A book on the shelf, bound ${dayText(a.at)}` : `In a binder on the shelf, since ${dayText(a.at)}`,
      tray: `Sealed ${dayText(a.env?.t)}${a.env?.to ? `, to ${a.env.to.split('\n')[0]}` : ''}`,
      bin: this.sheetOnly != null ? 'A sheet in the bin' : 'In the bin, crumpled',
    }[this.place];
    this.whereEl.textContent = where;
    const out = [];
    // Out to the machine: the room stays up, saying so, until it's there.
    const takeOut = (label, busy = 'Taking it out') => b(label, async () => { await A.takeOut(id); F.close(); }, 'primary', busy);
    // The sheet you're looking at, or the lot.
    const throwing = () => F.throwButtons(id, this.state, this.pages[this.i]?.idx ?? 0, b, this.stage);
    // Hold the sheet on show up to the light, and set the whole thing alight.
    const light = () => b('Hold it up to the light', () => app.window.open({ state: this.state, page: this.pages[Math.max(0, this.book ? this.i * 2 - 1 : this.i)]?.idx, title: d.title }));
    const burn = () => b('Burn it', () => this.burnIt(d), 'danger');
    const rename = () => b('Rename', async () => {
      await app.renameDoc(id);
      const t = id === app.doc.id ? app.doc.title : app.store.index.docs[id]?.title;
      if (t && this.entry) { this.entry.title = t; this.titleEl.textContent = t; }
    });
    if (this.place === 'desk') {
      if (d !== app.doc) out.push(takeOut('Put it in the machine'));
      out.push(b('File it', () => F.put(id, 'cabinet'), '', 'Filing it'));
      out.push(rename(), light());
      out.push(...throwing(), burn());
    } else if (this.place === 'cabinet') {
      out.push(takeOut('Take it out'));
      out.push(b('Put it in a binder', () => F.binderDialog(d)));
      out.push(rename(), light());
      out.push(...throwing(), burn());
    } else if (this.place === 'tray') {
      out.push(takeOut('Open the envelope', 'Opening it'));
      out.push(rename(), light());
      out.push(...throwing(), burn());
    } else if (this.binder) {
      out.push(takeOut('Take it out to type'));
      out.push(b('Bind it as a book', async () => { if (await F.bindDialog(d)) this.close(true); }));
      out.push(rename(), light());
      out.push(...throwing(), burn());
    } else if (this.book) {
      out.push(b('Make a copy to type on', async () => { await app.duplicateDoc(id); F.close(); }, 'primary', 'Copying'));
      out.push(b('Save as a booklet PDF', () => this.booklet(), '', 'Making the PDF'));
      out.push(rename(), light());
      out.push(b('Throw it away', crumpling(this.stage, () => F.put(id, 'bin')), 'danger', 'Throwing it away'), burn());
    } else if (this.sheetOnly != null) {
      out.push(b('Fish it out', async () => {
        const back = { desk: 'on the desk', cabinet: 'in its folder', shelf: 'in its binder', tray: 'in its envelope' };
        const place = await A.fishSheet(id, this.sheetOnly);
        this.close(true);
        F.render();
        app.ui.toast(id === app.doc.id ? 'Fished out, crumpled. The iron on the tool rail flattens it.' : `Fished out and back ${back[place] || 'with the rest'}, crumpled`, { ms: 3600 });
      }, 'primary', 'Fishing it out'));
    } else {
      out.push(b('Fish it out', async () => { await A.fishOut(id); F.close(); app.ui.toast('Fished out, crumpled. The iron on the tool rail flattens it.', { ms: 3600 }); }, 'primary', 'Fishing it out'));
      out.push(burn());
    }
    this.actionsEl.replaceChildren(...out);
  }

  /** The whole document up in smoke, once you've said so: no bin, no fishing it out. */
  async burnIt(d) {
    const app = this.app, title = d.title || 'Untitled';
    const ok = await app.dialogs.confirm(`Burn “${title}”?`, 'Every sheet of it goes up in smoke. There’s no bin to fish it out of afterwards.', 'Burn it', true);
    if (!ok || !this.isOpen) return;
    const page = this.stage.querySelector('.rd-page:not(.blank)');
    const snap = page?.querySelector('canvas');
    app.audio.flick();
    if (page && snap) {
      const r = page.getBoundingClientRect();
      await app.burn.run({ host: page, snap, origin: { x: r.left + r.width * 0.15, y: r.bottom - 6 }, over: true });
    }
    await app.archive.burnDoc(d.id);
    this.close(true);
    this.files.render();
    app.ui.toast(`“${title}” is ash. Gone for good.`, { ms: 3600 });
  }

  /** How many steps there are: sheets, or for a book the closed cover and then its spreads. */
  get steps() { return this.book ? Math.floor(this.pages.length / 2) + 2 : this.pages.length; }

  go(d) {
    if (!this.pages) return;
    const lo = this.book ? -1 : 0, hi = this.book ? this.steps - 2 : this.pages.length - 1;
    const n = clamp(this.i + d, lo, hi);
    if (n === this.i) return;
    const from = this.i;
    this.i = n;
    this.app.audio.pageTurn?.();
    if (this.book && !this.app.reducedMotion) this.turn(from, n);
    else this.layout();
  }

  /** The size a page shows at, to fill the stage. */
  fit(spread) {
    const r = this.stage.getBoundingClientRect();
    const pg = this.pages[0] || { w: 595, h: 842 };
    const k = Math.min((r.height - 24) / pg.h, (r.width - 40) / (pg.w * (spread ? 2 : 1)));
    return { k: Math.max(0.2, k), w: pg.w, h: pg.h };
  }

  /** A sheet drawn at the size it shows (cached). */
  async pageCanvas(i, k) {
    const pg = this.pages[i];
    if (!pg) return null;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const key = `${i}|${k.toFixed(3)}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const p = PageSurface.renderFull(this.app.ink, pg, k * dpr, { bound: this.book }).then((c) => {
      c.style.width = `${pg.w * k}px`; c.style.height = `${pg.h * k}px`;
      c.className = 'rd-canvas';
      c.setAttribute('aria-hidden', 'true');
      return c;
    });
    this.cache.set(key, p);
    return p;
  }

  sheetEl(i, k, side) {
    const pg = this.pages[i];
    const box = el('div', { class: `rd-page${side ? ` ${side}` : ''}` });
    if (!pg) { box.classList.add('blank'); return box; }
    box.style.width = `${pg.w * k}px`; box.style.height = `${pg.h * k}px`;
    // The picture is for the eyes; the words are there as words for a screen reader.
    const words = String(pageText(pg) || '').replace(/[ \t]+$/gm, '').replace(/^\n+|\n+$/g, '');
    box.setAttribute('role', 'document');
    box.setAttribute('aria-label', `Sheet ${i + 1}`);
    box.append(el('pre', { class: 'sr-only', text: words || 'This sheet is blank.' }));
    // Punched sheets let the desk show through: a dark board behind them, not a hole to nowhere.
    box.classList.toggle('holed', isPunched(pg) && !this.book);
    this.pageCanvas(i, k).then((c) => { if (c && this.isOpen) box.append(c.cloneNode ? cloneCanvas(c) : c); });
    if (this.binder) {
      // The rings, through the holes.
      for (const h of holeCircles(pg)) {
        const r = el('span', { class: 'rd-ring', 'aria-hidden': 'true' });
        r.style.top = `${h.y * k}px`; r.style.left = `${(h.x - 4) * k}px`;
        box.append(r);
      }
    }
    return box;
  }

  layout() {
    if (!this.pages) return;
    const n = this.pages.length;
    if (this.lastHeadI !== this.i && !this.book && this.sheetOnly == null) { this.lastHeadI = this.i; this.renderHead(); }
    this.prevBtn.disabled = this.i <= (this.book ? -1 : 0);
    this.nextBtn.disabled = this.i >= (this.book ? this.steps - 2 : n - 1);
    if (this.book) return this.layoutBook();
    const { k } = this.fit(false);
    this.countEl.textContent = n > 1 ? `Sheet ${this.i + 1} of ${n}` : '1 sheet';
    this.stage.replaceChildren(el('div', { class: `rd-spread${this.binder ? ' in-binder' : ''}` }, this.sheetEl(this.i, k)));
  }

  /** Spread s: 0 is the inside cover and page 1, then pages 2–3, 4–5… */
  spreadPages(s) { return s === 0 ? [null, 0] : [s * 2 - 1, s * 2]; }

  coverEl(k, pg) {
    const C = COVERS[this.doc.archive?.cover] || COVERS.oxblood;
    const cover = el('div', { class: 'rd-cover' },
      el('span', { class: 'rd-label' }, el('span', { class: 'typed', text: this.doc.archive?.spine || this.doc.title || 'Untitled' })));
    cover.style.width = `${pg.w * k}px`; cover.style.height = `${pg.h * k}px`;
    cover.style.setProperty('--cloth', C.cloth);
    return cover;
  }

  layoutBook() {
    const { k, w, h } = this.fit(this.i >= 0);
    const pg = { w, h };
    if (this.i < 0) {
      this.countEl.textContent = 'Cover';
      this.stage.replaceChildren(el('div', { class: 'rd-spread book closed' }, this.coverEl(k, pg)));
      return;
    }
    const [l, r] = this.spreadPages(this.i);
    const n = this.pages.length;
    this.countEl.textContent = l == null ? `Page 1 of ${n}` : r < n ? `Pages ${l + 1}–${r + 1} of ${n}` : `Page ${l + 1} of ${n}`;
    const left = l == null ? el('div', { class: 'rd-page left endpaper' }) : this.sheetEl(l, k, 'left');
    if (l == null) { left.style.width = `${w * k}px`; left.style.height = `${h * k}px`; }
    const right = r < n ? this.sheetEl(r, k, 'right') : el('div', { class: 'rd-page right endpaper' });
    if (r >= n) { right.style.width = `${w * k}px`; right.style.height = `${h * k}px`; }
    const spread = el('div', { class: 'rd-spread book' }, left, right, el('span', { class: 'rd-gutter', 'aria-hidden': 'true' }));
    spread.style.setProperty('--cloth', (COVERS[this.doc.archive?.cover] || COVERS.oxblood).cloth);
    this.stage.replaceChildren(spread);
  }

  /** A leaf turns over the gutter, then the spread settles. */
  turn(from, to) {
    const fwd = to > from;
    const spread = this.stage.querySelector('.rd-spread');
    if (!spread || from < 0 || to < 0) { this.layout(); return; }
    const { k, w, h } = this.fit(true);
    const [fl, fr] = this.spreadPages(from), [tl, tr] = this.spreadPages(to);
    const n = this.pages.length;
    const face = (i, side) => {
      if (i == null || i >= n) { const e = el('div', { class: `rd-page ${side} endpaper` }); e.style.width = `${w * k}px`; e.style.height = `${h * k}px`; return e; }
      return this.sheetEl(i, k, side);
    };
    // Underneath: the far page of the new spread shows as the leaf lifts.
    const under = fwd ? face(tr, 'right') : face(tl, 'left');
    under.classList.add('under');
    const leaf = el('div', { class: `rd-leaf ${fwd ? 'fwd' : 'back'}` }, el('div', { class: 'leaf-front' }, face(fwd ? fr : fl, fwd ? 'right' : 'left')), el('div', { class: 'leaf-back' }, face(fwd ? tl : tr, fwd ? 'left' : 'right')));
    leaf.style.width = `${w * k}px`; leaf.style.height = `${h * k}px`;
    spread.append(under, leaf);
    spread.querySelector(fwd ? '.rd-page.right:not(.under)' : '.rd-page.left:not(.under)')?.classList.add('lifted');
    leaf.getBoundingClientRect();
    leaf.classList.add('go');
    clearTimeout(this.turnT);
    this.turnT = setTimeout(() => { if (this.isOpen) this.layout(); }, 620);
  }

  /** Printed as a booklet: sheets folded in half, two pages a side, in the order they'll be read. */
  async booklet() {
    const app = this.app, ex = app.exporter, pages = this.pages;
    const n = Math.ceil(pages.length / 4) * 4;
    const order = [];
    for (let i = 0; i < n / 2; i += 2) order.push([n - 1 - i, i], [i + 1, n - 2 - i]);
    const pg = pages[0], dpi = 2.2;
    const items = order.map(([a, b]) => async () => {
      const c = makeCanvas(Math.ceil(pg.w * 2 * dpi), Math.ceil(pg.h * dpi));
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
      for (const [i, x] of [[a, 0], [b, pg.w * dpi]]) {
        if (!pages[i]) continue;
        const s = await PageSurface.renderFull(app.ink, pages[i], dpi, { bound: true });
        g.drawImage(s, x, 0);
      }
      return { canvas: c, w: pg.w * 2, h: pg.h };
    });
    const name = (this.doc.archive?.spine || this.doc.title || 'Book').replace(/[\\/:*?"<>|]+/g, ' ').trim();
    await ex.run('Booklet', () => ex.savePdfPages(`${name} — booklet.pdf`, items, this.doc.title));
  }
}

function cloneCanvas(c) {
  const d = makeCanvas(c.width, c.height);
  d.getContext('2d').drawImage(c, 0, 0);
  d.style.cssText = c.style.cssText;
  d.className = c.className;
  return d;
}
