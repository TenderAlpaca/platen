// Bootstrap, capability detection and wiring.

import { uid, randomSeed, debounce, isDarkTheme, prefersReducedMotion, clamp, el } from './util.js';
import { MACHINES, machineById, PRESETS, DEFAULT_MACHINE, PAPERS, togglesFor, travels, DESKS } from './profiles.js';
import { createDoc, Derivation, pitchOf, baselineY, docText, countWords, markBBox, HALF_PT, livePages } from './model.js';
import { InkEngine } from './render/ink.js';
import { PageSurface } from './render/page.js';
import { Camera, ZOOM_MIN } from './render/camera.js';
import { Hammer } from './render/hammer.js';
import { MachineView } from './render/machine.js';
import { paintDesk } from './render/desk.js';
import { Lighting, DEFAULT_LIGHT } from './render/light.js';
import { AudioEngine, DEFAULT_MIX } from './audio.js';
import { Store } from './store.js';
import { Input } from './input.js';
import { Machine } from './machine.js';
import { Hud } from './ui/hud.js';
import { Dialogs, Toasts } from './ui/dialogs.js';
import { Menu } from './ui/menu.js';
import { PageStack } from './ui/pagestack.js';
import { Debug } from './ui/debug.js';
import { KeysHelp } from './ui/keyshelp.js';
import { Lcd } from './ui/lcd.js';
import { TopBar } from './ui/topbar.js';
import { AutoType } from './features/autotype.js';
import { Replay } from './features/replay.js';
import { Exporter } from './features/export.js';
import { importFile } from './features/import.js';
import { Stats } from './features/stats.js';
import { Props } from './features/props.js';
import { ZoomBar } from './ui/zoombar.js';
import { onStampFont } from './render/marks.js';
import { StampTray, DEFAULT_STAMP_PREFS } from './ui/stamptray.js';
import { ToolRail } from './ui/toolrail.js';
import { LineGauge } from './ui/gauge.js';
import { keyOf } from './ui/shortcuts.js';
import { Post } from './features/post.js';
import { Speedo } from './ui/speedo.js';
import { Search } from './features/search.js';
import { Window } from './features/window.js';
import { Burn } from './features/burn.js';
import { Lessons } from './features/lessons.js';
import { Archive } from './features/archive.js';
import { Files } from './ui/files.js';
import { TouchKeys } from './ui/touchkeys.js';
import { StartScreen } from './ui/start.js';

const $ = (s) => document.querySelector(s);
const NON_PRESET_KEYS = ['caret', 'jamWindowMs'];
const computeToggles = togglesFor;
/** What the speed gauge counts as a stroke. */
const KEYSTROKES = new Set(['strike', 'space', 'return', 'tab']);

class App {
  constructor() {
    this.reducedMotion = prefersReducedMotion();
    this.ink = new InkEngine();
    this.audio = new AudioEngine(this);
    this.store = new Store();
    this.camera = new Camera(this, $('#world'));
    this.hammer = new Hammer(this, $('#hammer'));
    this.machineView = new MachineView(this, $('#machine'));
    this.surface = new PageSurface(this, $('#sheet'));
    this.machine = new Machine(this);
    this.stats = new Stats(this);
    this.exporter = new Exporter(this);
    this.hud = new Hud(this);
    this.dialogs = new Dialogs(this, $('#dialogs'));
    this.toasts = new Toasts($('#toasts'));
    this.prefs = { autoWpm: 70, look: { desk: 'auto', light: { ...DEFAULT_LIGHT }, props: false, machine: true }, looks: [], stamps: { ...DEFAULT_STAMP_PREFS, custom: [] } };
    this.lighting = new Lighting(this);
    this.props = new Props(this);
    this.zoombar = new ZoomBar(this);
    this.toolrail = new ToolRail(this);
    this.gauge = new LineGauge(this);
    this.post = new Post(this);
    this.speedo = new Speedo(this);
    this.lessons = new Lessons(this);
    this.archive = new Archive(this);
    this.search = new Search(this);
    this.start = new StartScreen(this);
    this.files = new Files(this);
    this.window = new Window(this);
    this.burn = new Burn(this);
    this.stampTray = new StampTray(this);
    // Stamps drawn before their typeface arrived get redrawn with it.
    onStampFont(() => { this.surface.refresh(); this.pagestack.update(); this.props.draw(); this.stampTray?.refresh(); });
    this.viewPage = 0;
    this.viewCarbon = false;
    this.loading = true;
    this.pending = [];
    this.batch = 0;
    this.pendingDeletes = new Map();
    this.lastThumb = 0;
    this.flexFrames = 0;
    this.lastVisible = null;
    const app = this;
    this.ui = {
      hint: (t, k, ms) => app.hud.hint(t, k, ms),
      clearHint: (k) => app.hud.clearHint(k),
      flashMargin: () => app.hud.flashMargin(),
      bellGlow: () => app.hud.bellGlow(),
      toast: (t, o) => app.toasts.show(t, o),
      closeMenu: () => app.menu?.close(),
      wake: () => app.wakeUi(),
      get menuOpen() { return !!app.menu?.isOpen || !!app.files?.isOpen || !!app.window?.isOpen; },
      get modalOpen() { return app.dialogs.open; },
      get menu() { return app.menu; },
    };
    // A placeholder document so the desk renders while storage loads.
    this.doc = createDoc({ id: 'loading', title: 'Untitled', seed: 1 });
    this.deriv = new Derivation(this.doc);
    this.toggles = computeToggles(this.doc.settings);
    this.input = new Input(this, $('#trap'), $('#stage'));
    this.touchKeys = new TouchKeys(this);
    this.autotype = new AutoType(this);
    this.replay = new Replay(this);
    this.pagestack = new PageStack(this);
    this.debug = new Debug(this);
    this.keysHelp = new KeysHelp(this);
    this.lcd = new Lcd(this);
    this.topbar = new TopBar(this);
    this.scheduleSave = debounce(() => this.saveNow(), 1500);
    this.saveCam = debounce(() => this.store.saveIndexExtras({ cam: this.camState() }), 2000);
    this.savePrefs = debounce(() => this.store.savePrefs({
      mix: this.audio.mix, autoWpm: this.prefs.autoWpm, keysHelp: this.prefs.keysHelp, look: this.prefs.look, looks: this.prefs.looks, stamps: this.prefs.stamps, stackSeen: !!this.prefs.stackSeen,
      speedo: this.prefs.speedo, lessons: this.prefs.lessons, envelope: this.prefs.envelope, dittoCount: this.prefs.dittoCount, skipStart: !!this.prefs.skipStart,
    }), 600);
  }

  get state() { return this.deriv.state; }

  // ── boot ────────────────────────────────────────────────────────────
  async boot() {
    this.bindGlobal();
    this.applyTheme();
    this.showPage(0, { instantCamera: true });
    this.hud.hint('Loading your desk…', 'loading', 20000);
    requestAnimationFrame((t) => this.frame(t));
    this.fontsReady = this.ink.loadFonts();
    await Promise.all([this.store.init(), this.fontsReady]);
    this.ink.invalidate();
    const prefs = await this.store.getPrefs();
    this.audio.setMix({ ...DEFAULT_MIX, ...(prefs.mix || {}) });
    if (prefs.autoWpm) this.prefs.autoWpm = prefs.autoWpm;
    if (typeof prefs.keysHelp === 'boolean') this.prefs.keysHelp = prefs.keysHelp;
    if (prefs.stackSeen) this.prefs.stackSeen = true;
    if (prefs.look && typeof prefs.look === 'object') {
      const l = prefs.look;
      this.prefs.look = { ...this.prefs.look, ...l, light: { ...DEFAULT_LIGHT, ...(l.light || {}) } };
    }
    if (Array.isArray(prefs.looks)) this.prefs.looks = prefs.looks.filter((x) => x && typeof x.name === 'string').slice(0, 30);
    if (prefs.stamps && typeof prefs.stamps === 'object') {
      const st = prefs.stamps;
      this.prefs.stamps = { ...DEFAULT_STAMP_PREFS, ...st, custom: Array.isArray(st.custom) ? st.custom.filter((l) => Array.isArray(l) && l.every((x) => typeof x === 'string')).slice(-6) : [] };
    }
    // The desk things' own settings: plain objects, checked loosely, kept if they look right.
    const obj = (v) => v && typeof v === 'object' && !Array.isArray(v);
    if (obj(prefs.speedo)) this.prefs.speedo = { on: !!prefs.speedo.on, best: Number(prefs.speedo.best) || 0, strokes: Number(prefs.speedo.strokes) || 0,
      ...(Number.isFinite(prefs.speedo.x) && Number.isFinite(prefs.speedo.y) ? { x: prefs.speedo.x, y: prefs.speedo.y } : {}) };
    if (obj(prefs.lessons)) this.prefs.lessons = { limit: [0, 60, 180, 300].includes(prefs.lessons.limit) ? prefs.lessons.limit : 0,
      best: obj(prefs.lessons.best) ? prefs.lessons.best : {}, doc: typeof prefs.lessons.doc === 'string' ? prefs.lessons.doc : null,
      back: typeof prefs.lessons.back === 'string' ? prefs.lessons.back : null, log: Array.isArray(prefs.lessons.log) ? prefs.lessons.log.slice(-200) : [],
      holder: (() => {
        const H = obj(prefs.lessons.holder) ? prefs.lessons.holder : {};
        const out = { size: Number.isFinite(H.size) ? clamp(Math.round(H.size), 10, 26) : null };
        for (const k of ['wide', 'narrow']) if (obj(H[k]) && ['x', 'y', 'w', 'h'].every((f) => Number.isFinite(H[k][f]))) out[k] = { x: H[k].x, y: H[k].y, w: H[k].w, h: H[k].h };
        return out;
      })() };
    if (obj(prefs.envelope)) this.prefs.envelope = { to: String(prefs.envelope.to || ''), from: String(prefs.envelope.from || ''), town: String(prefs.envelope.town || ''), pdf: !!prefs.envelope.pdf };
    if (Number.isFinite(prefs.dittoCount)) this.prefs.dittoCount = prefs.dittoCount;
    this.prefs.skipStart = !!prefs.skipStart;
    this.keysHelp.init();
    this.speedo.init();
    // Which document: #doc-<id>, then the last one open, then the newest, else a new one.
    const fromHash = (location.hash.match(/^#doc-([A-Za-z0-9_.~:@+-]+)$/) || [])[1];
    const ids = [fromHash, this.store.index.last, this.store.listDocs()[0]?.id].filter(Boolean);
    let doc = null;
    for (const id of ids) { doc = await this.store.loadDoc(id).catch(() => null); if (doc) break; }
    if (!doc) doc = this.makeDoc();
    await this.openDocObject(doc, { save: !this.store.index.docs[doc.id], restoreCam: true });
    this.menu = new Menu(this);
    this.menu.refresh();
    this.loading = false;
    this.onMachineChanged();
    this.hud.clearHint('loading');
    // Only mention storage when something went wrong.
    if (this.store.backend === 'memory') this.ui.toast('This browser can’t store documents here, so your work isn’t saved. Export it from the menu to keep it.', { ms: 9000 });
    else if (this.store.notes.length) this.ui.toast('Couldn’t reach your account, so your work is saved in this browser for now.', { ms: 6000 });
    this.updateBadges();
    const pend = this.pending; this.pending = [];
    for (const it of pend) this.onIntent(it);
    if (document.fonts) document.fonts.addEventListener('loadingdone', () => this.onLateFonts());
    setTimeout(() => this.archive.pruneEmpty(), 1500);
    // The start screen, unless you'd rather go straight to your writing.
    if (!this.prefs.skipStart) this.start.show();
    else if (!this.doc.events.some((e) => e.k === 'strike')) {
      const keyboard = matchMedia('(hover: hover) and (pointer: fine)').matches;
      this.hud.hint(keyboard ? 'Start typing. Esc opens the menu.' : 'Tap the paper, or the keyboard button, to type.', 'welcome', 5000);
    }
  }

  makeDoc(from) {
    const base = from || this.doc;
    const settings = from ? JSON.parse(JSON.stringify(base.settings)) : undefined;
    const now = Date.now();
    const title = `Untitled — ${new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${new Date(now).toTimeString().slice(0, 5)}`;
    return createDoc({ id: uid('d'), title, machine: from ? this.state.m : DEFAULT_MACHINE, settings, seed: randomSeed(), created: now });
  }

  onLateFonts() {
    const before = this.ink.fontsLoaded.size;
    for (const f of this.ink.families()) if (document.fonts.check(`24px "${f}"`)) this.ink.fontsLoaded.add(f);
    if (this.ink.fontsLoaded.size !== before) {
      this.ink.invalidate();
      this.surface.refresh();
      this.hammer.slugCache.clear();
    }
  }

  bindGlobal() {
    addEventListener('resize', debounce(() => this.onResize(), 120));
    if (window.visualViewport) {
      visualViewport.addEventListener('resize', () => { this.camera.resize(); this.camera.apply(); });
      visualViewport.addEventListener('scroll', () => { this.camera.resize(); this.camera.apply(); });
    }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.saveNow();
      else if (this.audio.ctx) this.audio.ensure();
    });
    addEventListener('pagehide', () => this.saveNow());
    addEventListener('hashchange', () => {
      const id = (location.hash.match(/^#doc-([A-Za-z0-9_.~:@+-]+)$/) || [])[1];
      if (id && id !== this.doc.id && !this.loading) this.openDocument(id);
    });
    try {
      matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (e) => { this.reducedMotion = e.matches; });
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.applyTheme());
    } catch { /* old browsers */ }
    new MutationObserver(() => this.applyTheme()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    this.watchDpr();
    // Drag and drop import.
    const drop = $('#dropzone');
    addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); drop.hidden = false; } });
    addEventListener('dragleave', (e) => { if (e.target === drop || !e.relatedTarget) drop.hidden = true; });
    addEventListener('drop', (e) => {
      drop.hidden = true;
      const f = e.dataTransfer?.files?.[0];
      if (f) { e.preventDefault(); importFile(this, f); }
    });
    $('#kh-btn').addEventListener('pointerenter', () => this.wakeUi());
  }

  watchDpr() {
    const mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    const on = () => { mq.removeEventListener('change', on); this.onZoom(this.camera.k); this.hammer.resize(); this.machineView.resize(); this.watchDpr(); };
    try { mq.addEventListener('change', on); } catch { /* */ }
  }

  defaultZoom() {
    // Typing on a phone with its keyboard up: type you can read (see TouchKeys).
    if (this.touchKeys?.up && this.touchKeys.typingZoom) return this.touchKeys.typingZoom;
    return innerWidth < 600 ? 0.8 : 1;
  }

  onResize() {
    this.camera.resize();
    // Until the user zooms, the default zoom follows the width (the frame may start narrow).
    if (!this.camera.userZoomed && !this.camera.fitPrev && Math.abs(this.camera.zoom - this.defaultZoom()) > 1e-3) {
      this.camera.zoom = this.defaultZoom();
      this.onZoom(this.camera.k);
    }
    // A smaller window has a lower zoom limit.
    if (this.camera.zoom > this.camera.maxZoom) this.camera.setZoom(this.camera.maxZoom);
    this.zoombar?.refresh();
    this.hammer.resize();
    this.machineView.resize();
    this.applyTheme();
    this.moveCamera({ instant: true });
    this.camera.apply();
  }

  /** The desk to draw: your choice, or the machine's own. */
  deskId() {
    const d = this.prefs.look.desk;
    return d && d !== 'auto' && DESKS[d] ? d : machineById(this.state.m).theme.desk;
  }

  /** Paint the desk, its varnish lit from where the light is now. */
  paintDeskNow(dark = isDarkTheme()) {
    const L = this.lighting.direction();
    const key = `${this.deskId()}|${dark}|${L.x.toFixed(2)}|${L.y.toFixed(2)}|${window.devicePixelRatio}`;
    const P = this.deskPainted, w = innerWidth, h = innerHeight;
    // A phone keyboard coming up only makes the window shorter: the desk already painted still fits.
    if (P && P.key === key && P.w === w && h <= P.h) return;
    paintDesk($('#desk'), this.deskId(), dark, null, L);
    this.deskPainted = { key, w, h };
    this.deskGen = (this.deskGen || 0) + 1;
  }

  /** A fresh ribbon: if the desk things are out, your fingers get inky. */
  onRibbonFitted() { this.props.ribbonFitted(); }

  applyTheme() {
    const dark = isDarkTheme();
    const prof = machineById(this.state.m);
    this.lighting.set(this.prefs.look.light, prof.theme.lampWarmth, dark);
    this.paintDeskNow(dark);
    document.body.classList.toggle('dark', dark);
    this.props?.layout();
  }

  /** Change desk, light or props (global, not per document). */
  setLook(partial) {
    const look = this.prefs.look;
    if (partial.props && !look.props) this.props.refill();
    if (partial.light) look.light = { ...look.light, ...partial.light };
    for (const [k, v] of Object.entries(partial)) if (k !== 'light') look[k] = v;
    this.applyTheme();
    this.savePrefs();
    this.menu?.refresh();
  }

  // ── documents ───────────────────────────────────────────────────────
  async openDocObject(doc, { save = false, restoreCam = false } = {}) {
    if (this.replay.open) this.replay.close();
    this.autotype.stop();
    this.machine.reset();
    this.lcd?.clear();
    // Leaving a document: an untouched one is cleared away, anything else is saved with a fresh picture.
    if (this.doc && this.doc.id !== 'loading' && this.doc.id !== doc.id && !(await this.archive.leaving(this.doc))) await this.saveNow(true);
    this.lessons?.onDoc(doc.id);
    this.doc = doc;
    this.deriv = new Derivation(doc);
    this.toggles = computeToggles(doc.settings);
    // Documents from before type could clog start clogging from their next letter, not retroactively.
    this.clogPending = this.state.cfg.clog == null && !!this.toggles.clog;
    this.hud.clearSheens();
    this.hammer.bars = []; this.hammer.jammed = null;
    this.camera.look = { x: 0, y: 0 };
    this.camera.fitPrev = null;
    const cam = this.store.index.cam;
    if (restoreCam && cam && cam.doc === doc.id && cam.uz) { this.camera.zoom = clamp(cam.zoom || 1, ZOOM_MIN, this.camera.maxZoom); this.camera.userZoomed = true; }
    else if (!this.camera.userZoomed) this.camera.zoom = this.defaultZoom();
    this.onMachineChanged(true);
    this.showPage(this.state.page, { instantCamera: true });
    this.onZoom(this.camera.k);
    if (restoreCam && cam && cam.doc === doc.id && (cam.lx || cam.ly)) {
      this.camera.apply();
      this.camera.look = { x: cam.lx || 0, y: cam.ly || 0 };
      this.camera.clampLook();
      this.camera.apply();
      this.onLookChange(this.camera.isLooking());
    }
    try { history.replaceState(null, '', `#doc-${doc.id}`); } catch { /* sandboxed */ }
    this.store.index.last = doc.id;
    if (save) await this.saveNow();
    else this.store.saveIndexExtras({ last: doc.id });
    this.menu?.refresh();
    this.archive.changed();
    this.pagestack.update();
    this.hud.updateA11y();
  }

  async openDocument(id) {
    if (id === this.doc.id) { this.menu?.close(); return; }
    const doc = await this.store.loadDoc(id).catch(() => null);
    if (!doc) { this.ui.toast('Couldn’t open that document'); return; }
    await this.openDocObject(doc);
    this.menu?.close();
  }

  async newDocument() {
    const doc = this.makeDoc(this.doc);
    await this.openDocObject(doc, { save: true });
    this.menu?.close();
    this.ui.hint('New document', 'doc', 1600);
  }

  async renameDoc(id) {
    const cur = id === this.doc.id;
    const entry = cur ? this.doc : this.store.index.docs[id];
    const t = await this.dialogs.prompt('Rename document', 'Title', entry?.title || '');
    if (!t) return;
    if (cur) { this.doc.title = t; await this.saveNow(); }
    else {
      const d = await this.store.loadDoc(id);
      if (!d) return;
      d.title = t; d._saved = d.events.length;
      const meta = this.store.index.docs[id] || {};
      await this.store.saveDoc(d, { pages: meta.pages, words: meta.words });
    }
    this.menu?.refresh();
    this.archive.changed();
  }

  async duplicateDoc(id) {
    const src = id === this.doc.id ? this.doc : await this.store.loadDoc(id);
    if (!src) return;
    const copy = {
      ...JSON.parse(JSON.stringify({ title: src.title, created: src.created, v: src.v, seed: src.seed, settings: src.settings, machine: src.machine, base: src.base || 3 })),
      id: uid('d'), updated: Date.now(), events: src.events.map((e) => ({ ...e })), thumb: src.thumb || null, _saved: 0,
    };
    copy.title = `${src.title} (copy)`;
    const d2 = new Derivation(copy);
    await this.store.saveDoc(copy, { pages: d2.state.pages.length, words: countWords(docText(d2.state)) });
    this.archive.changed();
    this.ui.toast(`Duplicated “${src.title}”`, { action: 'Open', onAction: () => this.openDocument(copy.id) });
  }

  /**
   * Set the sheet on show alight at `at` (page points). It burns away to nothing; but the sheet
   * behind it keeps the dents, and the ribbon every letter. Burnt is burnt: no undo, no bin.
   */
  async burnSheet(at) {
    const S = this.state, idx = this.viewPage, pg = S.pages[idx];
    if (!pg || this.burning || this.loading || this.replay.open || this.viewCarbon || S.burnt?.[idx] || S.discarded?.[idx]) return false;
    this.burning = true;
    const host = this.surface.host;
    try {
      const scale = Math.min(this.camera.k * Math.min(devicePixelRatio || 1, 2), 3);
      const snap = await PageSurface.renderFull(this.ink, pg, scale, {});
      const origin = this.camera.pageToScreen(at.x, at.y);
      const n = livePages(S).find((p) => p.i === idx)?.n ?? idx + 1;
      await this.burn.run({ host, snap, origin });
      this.append({ t: this.docT(), k: 'burn', page: idx, seed: randomSeed() });
      this.pagestack.update();
      this.ui.toast(S.backingAt != null ? `Sheet ${n} burnt. The backing sheet still has the dents, and the ribbon every letter.` : `Sheet ${n} burnt. The ribbon still has every letter.`, { ms: 6000 });
      return true;
    } finally {
      host.style.visibility = '';
      this.burning = false;
    }
  }

  /**
   * The backing sheet out from behind the paper, into the machine where you can see it (and rub it
   * with the side of a pencil to read what's pressed into it). A fresh one goes in behind.
   */
  takeOutBacking() {
    const S = this.state;
    if (S.backingAt == null || this.loading || this.replay.open || this.burning) return;
    this.audio.feed?.(420);
    this.append({ t: this.docT(), k: 'backingOut', size: S.pages[S.page]?.size || 'A4' });
    this.props.side = true;
    this.props.pickUp('pencil', this.props.ptr?.x, this.props.ptr?.y);
    this.ui.hint('The backing sheet, in the machine. Shade it with the side of the pencil and what was typed in front of it comes up white. A fresh one is behind it now.', 'backing', 7000);
  }

  /** Into the bin, crumpled: it stays there until the bin is emptied. */
  async deleteDoc(id) {
    const entry = id === this.doc.id ? { title: this.doc.title } : this.store.index.docs[id];
    const title = entry?.title || 'Untitled';
    this.audio.ensure();
    this.audio.crumple();
    await this.archive.throwAway(id);
    this.menu?.refresh();
    this.ui.toast(`“${title}” is in the bin`, { action: 'Fish it out', ms: 8000, onAction: () => this.archive.fishOut(id) });
  }

  camState() {
    return { doc: this.doc.id, zoom: this.camera.fitPrev ?? this.camera.zoom, uz: !!this.camera.userZoomed, lx: Math.round(this.camera.look.x), ly: Math.round(this.camera.look.y) };
  }

  /** Save the open document; `freshThumb` redraws its picture (it's leaving the machine, or being put away). */
  async saveNow(freshThumb) {
    if (this.loading || !this.doc || this.doc.id === 'loading') return;
    this.scheduleSave.cancel?.();
    const S = this.replay.open ? this.replay.liveDeriv.state : this.state;
    const info = { pages: livePages(S).length, words: countWords(docText(S)), cam: this.camState() };
    if (freshThumb || !this.doc.thumb || Date.now() - this.lastThumb > 15000) {
      this.lastThumb = Date.now();
      try {
        const first = livePages(S)[0]?.pg || S.pages[0];
        const c = await PageSurface.renderFull(this.ink, first, 110 / first.w, {});
        const cx = c.getContext('2d');
        cx.globalCompositeOperation = 'destination-over'; cx.setTransform(1, 0, 0, 1, 0, 0);
        cx.fillStyle = '#d9d3c7'; cx.fillRect(0, 0, c.width, c.height); // punched holes, not black
        info.thumb = c.toDataURL('image/jpeg', 0.72);
      } catch { /* thumbnails are optional */ }
    }
    await this.store.saveDoc(this.doc, info);
    // Leaving the machine (or put away): its words are kept for searching your files.
    if (freshThumb) this.search?.remember(this.doc, S);
    this.updateBadges();
  }

  // ── events ──────────────────────────────────────────────────────────
  docT() {
    const last = this.doc.events.length ? this.doc.events[this.doc.events.length - 1].t : 0;
    return Math.max(last, Date.now() - this.doc.created);
  }

  /** Append an event to the open document, then update every view of it. */
  append(ev, opts = {}) {
    if (this.clogPending && ev.k === 'strike' && !opts.replay && !this.replay.open) {
      this.clogPending = false;
      this.deriv.append({ t: ev.t, k: 'config', c: { clog: true } });
    }
    const fx = this.deriv.append(ev);
    if (!this.replay.open) {
      this.doc.updated = Date.now();
      this.scheduleSave();
      if (ev.k === 'strike') this.stats.onStrike();
    }
    if (this.batch) return fx;
    this.handleFx(fx, opts);
    // A stroke for the speed gauge (replays move the needle too), and the typing class's clock.
    if (KEYSTROKES.has(ev.k) && !ev.d && !fx.noop) this.speedo?.key();
    if (!opts.replay && !this.replay.open) this.lessons?.onEvent(ev);
    return fx;
  }

  handleFx(fx, opts) {
    const S = this.state;
    if (fx.k === 'undo') {
      if (fx.noop) return;
      // Ctrl+Z on a throw brings the sheet back out of the bin; on a fish-out, puts it back in.
      if (fx.removed?.k === 'sheetDiscard') this.archive.sheetRestored(fx.removed.page);
      else if (fx.removed?.k === 'sheetRestore') this.archive.sheetBinned(fx.removed.page);
      if (fx.pageChanged || !S.pages[this.viewPage] || this.viewPage !== S.page) this.showPage(S.page);
      else {
        this.surface.rebind(S.pages[this.viewPage]);
        const rects = (fx.dirty || []).filter((d) => d.page === this.viewPage).map((d) => markBBox(d.mark));
        if (rects.length) this.surface.region(rects);
      }
      if (fx.removed && (fx.removed.k === 'machine' || fx.removed.k === 'config')) this.onMachineChanged();
      if (fx.removed && fx.removed.k === 'shuttle') { this.hammer.dirty = true; this.menu?.refresh(); }
      this.pagestack.update();
      this.moveCamera({ moveMs: 120 });
      this.hud.layout(); this.hud.updateA11y();
      this.afterFx();
      return;
    }
    if (fx.restore != null || (fx.discard != null && fx.newSheet == null && fx.reinsert == null)) {
      if (fx.discard != null && this.viewPage === fx.discard) this.showPage(S.page);
      this.pagestack.update();
      this.pagestack.updateBrowse();
      return;
    }
    if (fx.paper) {
      // Folded, crumpled, ironed or punched: the whole sheet changes, so draw it again.
      if (fx.pages.includes(this.viewPage) && !this.viewCarbon) { this.surface.setPage(S.pages[this.viewPage]); this.surface.refresh(); }
      this.pagestack.update();
      this.afterFx();
      return;
    }
    if (fx.newSheet != null || fx.reinsert != null) {
      this.showPage(S.page, { instantCamera: true });
      this.pagestack.update();
      this.hud.updateA11y();
      return;
    }
    if (fx.mark && fx.page === this.viewPage && !this.viewCarbon) {
      this.surface.stamp();
      for (const m of fx.marks || [fx.mark]) if (m.k === 'f') this.hud.sheen(m);
    }
    if (fx.machine) this.onMachineChanged();
    if (fx.mark && fx.page !== this.viewPage) this.pagestack.update();
    else if (this.pagestack.visible) this.pagestack.scheduleUpdate();
    this.moveCamera(opts);
    this.hud.layout();
    this.hud.updateA11y();
    this.afterFx();
  }

  /** The line gauge follows the carriage, the loupe shows new ink, the rail shows what's switched in. */
  afterFx() {
    this.gauge?.update();
    this.props?.refreshLoupe();
    this.toolrail?.sync();
  }

  /** The open document's log was rewritten (the bin emptied): derive it afresh and redraw everything. */
  rederive() {
    this.deriv = new Derivation(this.doc);
    this.batchBegin();
    this.batchEnd();
  }

  batchBegin() { this.batch++; }
  batchEnd() {
    this.batch = Math.max(0, this.batch - 1);
    if (this.batch) return;
    this.onMachineChanged(true);
    this.showPage(this.state.page, { instantCamera: true });
    this.surface.refresh();
    this.hud.layout(); this.hud.updateA11y();
    this.pagestack.update();
    this.scheduleSave();
  }

  moveCamera(opts = {}) {
    const S = this.state;
    if (this.viewPage !== S.page || this.viewCarbon) return;
    const pitch = pitchOf(S);
    const a = this.aimFor(pitch);
    this.camera.setAim(a.x, a.y);
    this.camera.setCarriage(S.x + pitch / 2, baselineY(S), opts);
  }

  /** Zoomed far in (from 600 % to 2000 %), the view eases onto the letter just typed and centres it. */
  aimFor(pitch = pitchOf(this.state)) {
    const cam = this.camera;
    const deep = clamp((cam.zoom - 6) / 14, 0, 1);
    // The typing line sits at 58 % of the screen height; a letter's middle is about half a pitch above its baseline.
    return { x: -deep * pitch, y: deep * (-pitch * 0.45 + (cam.vh * 0.08) / cam.k) };
  }

  /** After a zoom change: re-frame if the deep-zoom aim moved (and you aren't looking around). */
  reaim() {
    if (this.loading || this.camera.isLooking()) return;
    const a = this.aimFor();
    if (Math.abs(a.x - this.camera.aim.x) < 1e-6 && Math.abs(a.y - this.camera.aim.y) < 1e-6) return;
    this.moveCamera({ instant: true });
  }

  showPage(idx, opts = {}) {
    const S = this.state;
    idx = clamp(idx, 0, Math.max(0, S.pages.length - 1));
    this.viewPage = idx;
    this.viewCarbon = !!opts.carbon;
    const pg = S.pages[idx];
    if (!pg) return;
    this.surface.setPage(pg, { carbon: this.viewCarbon, carbonColor: this.doc.settings.carbonColor });
    this.camera.setPage(pg);
    if (idx === S.page && !this.viewCarbon) this.moveCamera({ instant: opts.instantCamera });
    this.updateGhost(pg, idx);
    this.hud.layout();
    this.pagestack.updateBrowse();
    this.onLookChange(this.camera.isLooking());
    this.gauge?.update();
  }

  /** Onionskin: a whisper of the neighbouring sheet's text shows through. */
  async updateGhost(pg, idx) {
    const g = $('#ghost');
    const onion = PAPERS[pg.paper]?.onion && !this.viewCarbon;
    const S = this.state;
    const live = (i) => (S.pages[i] && !S.discarded?.[i] ? S.pages[i] : null);
    const nb = live(idx - 1) || live(idx + 1);
    if (!onion || !nb || !nb.marks.length) { g.hidden = true; return; }
    const c = await PageSurface.renderFull(this.ink, nb, 1.2, { inkOnly: true });
    if (this.viewPage !== idx) return;
    g.width = c.width; g.height = c.height;
    g.getContext('2d').drawImage(c, 0, 0);
    g.hidden = false;
    g.style.width = `${nb.w * this.camera.k}px`;
    g.style.height = `${nb.h * this.camera.k}px`;
  }

  ensureCarriageView(immediate) {
    const S = this.state;
    if (this.viewPage !== S.page || this.viewCarbon) this.showPage(S.page);
    if (this.camera.isLooking()) {
      this.camera.backToCarriage(immediate ? 0 : 250);
      if (!immediate && !this.reducedMotion) this.machine.busyFor(250);
    }
  }

  browseSheet(i, carbon) {
    if (this.replay.open) return;
    this.showPage(i, { carbon });
    this.pagestack.updateBrowse();
    // Fit the sheet below the bar that says which one it is, and beside the sheets panel if it's kept open.
    const bar = $('#browse');
    const top = bar.hidden ? 32 : bar.getBoundingClientRect().bottom + 14;
    const ps = this.pagestack;
    const left = ps.pinned && ps.visible ? ps.el.offsetWidth + 16 : 32;
    this.camera.fit({ top, left });
    this.pagestack.update();
  }

  reinsertSheet(page, half) {
    this.machine.intent({ type: 'reinsert', page, half });
    requestAnimationFrame(() => { this.camera.backToCarriage(250); this.pagestack.update(); });
  }

  /** Ctrl+Enter: pull the finished sheet out and feed a fresh one. */
  feedNewSheet(it = {}) {
    const S = this.state;
    const s = this.doc.settings;
    const mk = () => ({ t: this.docT(), k: 'sheetNew', paper: s.paper, size: s.paperSize });
    if (it.silent) { this.append(mk()); return; }
    const hasInk = S.pages[S.page].marks.length > 0;
    if (this.reducedMotion) { if (hasInk) this.audio.pageOut(); this.append(mk()); this.audio.feed(300); this.flashStack(); return; }
    const outMs = hasInk ? 420 : 0, feedMs = 700;
    this.machine.busyFor(outMs + feedMs + 40);
    if (hasInk) { this.audio.pageOut(); this.animateSheet('out', outMs); }
    setTimeout(() => {
      this.append(mk());
      this.animateSheet('in', feedMs);
      this.audio.feed(feedMs);
      if (hasInk) this.flashStack();
    }, outMs);
  }

  animateSheet(dir, ms) {
    const wrap = $('#sheet-wrap');
    const k = this.camera.k;
    const S = this.state;
    const pg = S.pages[S.page];
    if (dir === 'crumple') {
      const sheet = $('#sheet');
      const W = pg.w * k, H = pg.h * k;
      const ox = Math.min(W - 40, Math.max(40, S.x * k)), oy = Math.min(H - 40, Math.max(40, baselineY(S) * k));
      const N = 20;
      const rect = [], ball = [], tight = [];
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2 - Math.PI / 2;
        // Perimeter point of the sheet in direction a (from the crumple centre).
        const dx = Math.cos(a), dy = Math.sin(a);
        const tx = dx > 0 ? (W - ox) / dx : dx < 0 ? -ox / dx : Infinity;
        const ty = dy > 0 ? (H - oy) / dy : dy < 0 ? -oy / dy : Infinity;
        const d = Math.min(tx, ty);
        rect.push(`${(ox + dx * d).toFixed(1)}px ${(oy + dy * d).toFixed(1)}px`);
        const r1 = 150 * (0.65 + ((i * 7919) % 13) / 13 * 0.6);
        ball.push(`${(ox + dx * r1).toFixed(1)}px ${(oy + dy * r1).toFixed(1)}px`);
        const r2 = 70 * (0.7 + ((i * 104729) % 11) / 11 * 0.5);
        tight.push(`${(ox + dx * r2).toFixed(1)}px ${(oy + dy * r2).toFixed(1)}px`);
      }
      sheet.style.transformOrigin = `${ox}px ${oy}px`;
      return sheet.animate([
        { clipPath: `polygon(${rect.join(',')})`, transform: 'translate3d(0,0,0) rotate(0deg) scale(1)', filter: 'brightness(1)', opacity: 1, offset: 0 },
        { clipPath: `polygon(${ball.join(',')})`, transform: 'translate3d(0,0,0) rotate(-14deg) scale(0.9)', filter: 'brightness(0.86) contrast(1.15)', opacity: 1, offset: 0.42 },
        { clipPath: `polygon(${tight.join(',')})`, transform: 'translate3d(0,0,0) rotate(-40deg) scale(0.8)', filter: 'brightness(0.8) contrast(1.25)', opacity: 1, offset: 0.62 },
        { clipPath: `polygon(${tight.join(',')})`, transform: `translate3d(${-innerWidth * 0.45}px, ${innerHeight * 0.5}px, 0) rotate(-140deg) scale(0.35)`, filter: 'brightness(0.8) contrast(1.25)', opacity: 0, offset: 1 },
      ], { duration: ms, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
    }
    if (dir === 'out') {
      wrap.animate([{ transform: 'translate3d(0,0,0) rotate(0deg)', opacity: 1 },
        { transform: `translate3d(0, ${-(pg.h * k + 260)}px, 0) rotate(-1.4deg)`, opacity: 0.2 }],
      { duration: ms, easing: 'cubic-bezier(.55,0,.85,.35)' });
    } else {
      const d = (pg.y0 + 26) * k;
      wrap.animate([{ transform: `translate3d(0, ${d}px, 0)` }, { transform: 'translate3d(0,0,0)' }], { duration: ms, easing: 'cubic-bezier(.2,.7,.25,1)' });
    }
  }

  /** After a new sheet: the strip opens for a moment to show where the old one went, then the tab nudges. */
  flashStack() {
    this.pagestack.show(false, true);
    clearTimeout(this.stackTimer);
    this.stackTimer = setTimeout(() => {
      if (this.pagestack.pinned || this.pagestack.el.dataset.hover) return;
      this.pagestack.hide();
      setTimeout(() => this.pagestack.nudge(), 250);
    }, 1400);
  }

  /** Trash a sheet (default: the one in the machine). Goes through the machine queue so it lands after in-flight strikes. */
  trashSheet(page) {
    if (this.loading || this.replay.open) return;
    const S = this.state;
    if (page == null) page = this.viewCarbon ? S.page : this.viewPage;
    if (!S.pages[page] || S.discarded?.[page]) return;
    this.audio.ensure();
    this.machine.intent({ type: 'trash', page });
  }

  performTrash(page, it = {}) {
    const S = this.state;
    if (!S.pages[page] || S.discarded?.[page]) return;
    const s = this.doc.settings;
    const live = livePages(S);
    const n = live.find((p) => p.i === page)?.n ?? page + 1;
    // Trashing a blank sheet in the machine goes back to the previous sheet instead of feeding another blank one.
    let to = null;
    if (page === S.page && S.pages[page].marks.length === 0) {
      const others = live.filter((p) => p.i !== page);
      const target = others.filter((p) => p.i < page).pop() || others[0];
      if (target) to = target.i;
    }
    const nTo = to != null ? live.find((p) => p.i === to).n : null;
    const mk = () => {
      // Scrunched up on the way to the bin: if it ever comes back, it comes back crumpled.
      this.append({ t: this.docT(), k: 'crumple', page, seed: randomSeed() });
      return { t: this.docT(), k: 'sheetDiscard', page, paper: s.paper, size: s.paperSize, ...(to != null ? { to } : {}) };
    };
    const done = () => {
      const evIdx = this.doc.events.length - 1;
      this.archive.sheetBinned(page);
      const msg = to != null ? `Blank sheet in the bin. Back on sheet ${nTo}.` : `Sheet ${n} is in the bin`;
      this.ui.toast(msg, { action: 'Fish it out', ms: 8000, onAction: () => this.restoreSheet(page, evIdx) });
      this.flashStack();
    };
    if (page !== S.page) {
      this.audio.crumple();
      this.append(mk());
      done();
      return;
    }
    // The sheet in the machine: crumple it, then feed a fresh one.
    if (this.viewPage !== S.page || this.viewCarbon) this.ensureCarriageView(true);
    if (it.silent || this.reducedMotion) {
      this.audio.crumple();
      this.append(mk());
      this.audio.feed(300);
      done();
      return;
    }
    const outMs = 560, feedMs = 700;
    this.machine.busyFor(outMs + feedMs + 40);
    this.audio.crumple();
    const anim = this.animateSheet('crumple', outMs);
    setTimeout(() => {
      this.append(mk());
      anim?.cancel();
      this.animateSheet('in', feedMs);
      if (to != null) this.audio.platen(this.state.m, 4); else this.audio.feed(feedMs);
      done();
    }, outMs);
  }

  /** Bring a trashed sheet back: undo it if it's still the latest change, otherwise record a restore. */
  restoreSheet(page, evIdx) {
    const S = this.state;
    if (!S.discarded?.[page]) return;
    if (this.deriv.lastUndoableIndex() === evIdx) this.append({ t: this.docT(), k: 'undo' });
    else this.append({ t: this.docT(), k: 'sheetRestore', page });
    this.archive.sheetRestored(page);
    this.audio.feed(260);
    this.ui.toast('Sheet fished out of the bin, crumpled. The iron will flatten it.', { ms: 3500 });
    this.pagestack.update();
  }

  showPageEnd() { this.hud.layout(); this.ui.hint('End of page — Ctrl+Enter for a new sheet.', 'pageend', 3000); }

  onMachineChanged() {
    const S = this.state;
    const prof = machineById(S.m);
    this.camera.setKind(travels(prof) ? 'element' : 'typebar');
    this.moveCamera({ instant: true });
    this.applyTheme();
    if (prof.sound.hum) this.audio.humOn(prof.id); else this.audio.humOff();
    this.doc.machine = prof.id;
    this.hammer.dirty = true;
    const pgNow = S.pages[S.page];
    if (pgNow && !this.loading) this.ink.prewarm(prof.id, 72 / pitchOf(S), S.cfg.imp ?? 0.8, pgNow.paper, this.surface.scale);
    this.hud.layout();
    this.lcd.render();
    this.keysHelp.refresh();
    this.menu?.refresh();
    this.menu?.isOpen && this.menu.renderSamples();
  }

  switchMachine(id) {
    this.audio.ensure();
    this.onIntent({ type: 'machine', m: id });
    const p = machineById(id);
    // Machines that work differently say how, once per session.
    let how = '';
    if (p.mechanics.lineMemory && this.lcd.on) how = ' — type into the display, Return prints the line';
    else if (p.faces) how = ` — ${keyOf('shuttle')} swaps to the italic shuttle`;
    else if (p.mechanics.blindPt && this.toggles.blind !== false) how = " — capitals only, and you won't see a line until you roll it up";
    else if (p.proportional) how = ' — proportional spacing';
    this.seenHow = this.seenHow || new Set();
    if (how && !this.seenHow.has(id)) { this.seenHow.add(id); this.ui.hint(p.name + how, 'machine', 3600); }
    else this.ui.hint(p.name, 'machine', 1600);
    if (p.sound.hum) setTimeout(() => this.audio.humOn(id), 50);
  }

  setPitch(m, cpi) { this.onIntent({ type: 'config', c: { pitch: { [m]: cpi } } }); setTimeout(() => this.menu?.refresh(), 30); }

  // ── settings ────────────────────────────────────────────────────────
  setSetting(partial) {
    Object.assign(this.doc.settings, partial);
    this.doc.updated = Date.now();
    this.scheduleSave();
    if ('carbon' in partial || 'carbonColor' in partial) this.pagestack.update();
    if ('paper' in partial || 'paperSize' in partial) this.ui.hint('Applies to the next sheet — Ctrl+Enter feeds one', 'paper', 2600);
    this.menu?.refresh();
  }

  setMargins(partial) {
    const m = { ...this.doc.settings.margins, ...partial };
    this.doc.settings.margins = m;
    this.onIntent({ type: 'config', c: { margins: m } });
    setTimeout(() => this.hud.layout(), 30);
  }

  setLayout(partial) {
    Object.assign(this.doc.settings, partial);
    this.onIntent({ type: 'config', c: partial });
    this.menu?.refresh();
  }

  presetIsCustom() {
    const base = PRESETS[this.doc.settings.preset] || PRESETS.comfortable;
    return Object.entries(this.doc.settings.overrides || {}).some(([k, v]) => k in base && base[k] !== v);
  }

  setPreset(p) {
    const s = this.doc.settings;
    s.preset = p;
    const keep = {};
    for (const k of NON_PRESET_KEYS) if (s.overrides && k in s.overrides) keep[k] = s.overrides[k];
    s.overrides = keep;
    this.applyToggles();
  }

  setToggle(key, value) {
    const s = this.doc.settings;
    const base = PRESETS[s.preset] || PRESETS.comfortable;
    s.overrides = { ...(s.overrides || {}) };
    if (key in base && base[key] === value) delete s.overrides[key];
    else s.overrides[key] = value;
    this.applyToggles();
  }

  applyToggles() {
    const prev = this.toggles;
    this.toggles = computeToggles(this.doc.settings);
    const T = this.toggles;
    if (prev.imperfection !== T.imperfection || prev.wear !== T.wear) this.onIntent({ type: 'config', c: { imp: T.imperfection, wear: T.wear } });
    if (!!prev.clog !== !!T.clog || (T.clog && this.state.cfg.clog == null)) { this.clogPending = false; this.onIntent({ type: 'config', c: { clog: !!T.clog } }); }
    this.doc.updated = Date.now();
    this.scheduleSave();
    this.hud.layout();
    this.menu?.refresh();
    this.keysHelp.refresh();
  }

  // ── input routing ───────────────────────────────────────────────────
  onIntent(it) {
    if (this.loading) { this.pending.push(it); return; }
    if (this.burning) return; // hands off the machine while there's a fire on the desk
    if (this.replay.open && it.type !== 'unjam') return;
    if (this.autotype.running && !it.auto) {
      if (it.type !== 'unjam') { this.ui.hint('Auto-typing — Esc to stop', 'autotype', 1500); return; }
    }
    this.noteTyping();
    if (this.hud.hintKey === 'welcome') this.hud.clearHint('welcome');
    this.machine.intent(it);
  }

  shortcut(name, arg) {
    switch (name) {
      case 'escape':
        if (this.dialogs.open) { this.dialogs.closeTop(); return; }
        if (this.window?.isOpen) { this.window.close(); return; }
        if (this.files?.isOpen) { this.files.escape(); return; }
        if (this.stampTray.open) { this.stampTray.close(); return; }
        if (!this.toolrail.brushCard.hidden) { this.toolrail.closeBrush(); return; }
        if (this.props.held) { this.props.putDown(); return; }
        if (this.state.jammed) { this.machine.intent({ type: 'unjam' }); return; }
        if (this.autotype.running) { this.autotype.stop(); return; }
        if (this.replay.open) { this.replay.close(); return; }
        this.menu?.toggle();
        return;
      case 'newSheet': this.onIntent({ type: 'newSheet' }); return;
      case 'correctWord': this.onIntent({ type: 'correctWord' }); return;
      case 'undo': this.onIntent({ type: 'undo' }); return;
      case 'marginRelease': this.onIntent({ type: 'marginRelease' }); return;
      case 'ribbon': this.onIntent({ type: 'ribbonToggle' }); return;
      case 'machineN': if (MACHINES[arg]) this.switchMachine(MACHINES[arg].id); return;
      case 'machinePrev': case 'machineNext': case 'machineStep': {
        const d = name === 'machinePrev' ? -1 : name === 'machineNext' ? 1 : arg;
        const i = MACHINES.findIndex((m) => m.id === this.state.m);
        this.switchMachine(MACHINES[(i + d + MACHINES.length) % MACHINES.length].id);
        return;
      }
      case 'shuttle': this.onIntent({ type: 'shuttle' }); return;
      case 'lcd': if (!this.loading && !this.replay.open) this.lcd.toggle(); return;
      case 'fit': this.camera.fit(); return;
      case 'zoomIn': case 'zoomOut': case 'zoomStep': this.zoombar.step(name === 'zoomIn' ? 1 : name === 'zoomOut' ? -1 : arg); return;
      case 'sheetPrev': case 'sheetNext': this.stepSheet(name === 'sheetPrev' ? -1 : 1); return;
      case 'replay': if (!this.loading) this.replay.toggleOpen(); return;
      case 'debug': this.debug.toggle(); return;
      case 'trash': this.trashSheet(); return;
      case 'keys': this.keysHelp.toggle(); return;
      case 'save':
        this.saveNow().then(() => this.ui.toast(this.store.backend === 'memory' ? 'This browser can’t keep documents here: export it from the menu' : 'Saved'));
        return;
      case 'open': if (this.replay.open) this.replay.close(); if (!this.loading) this.files.toggle('desk'); return;
      case 'find': if (this.replay.open) this.replay.close(); if (!this.loading) this.files.find(); return;
      case 'newDoc': if (!this.loading) this.newDocument(); return;
      case 'pdf': this.exporter.run('PDF', () => this.exporter.pdf()); return;
      case 'mute':
        this.audio.setMix({ muted: !this.audio.mix.muted });
        this.savePrefs();
        this.menu?.refresh();
        this.updateBadges();
        this.ui.hint(this.audio.mix.muted ? 'Sound muted' : 'Sound on', 'mute', 1400);
        return;
      default:
        // The tool rail: Alt + a letter picks a tool up, or puts it down again.
        if (name.startsWith('tool:') && !this.loading && !this.replay.open) {
          if (this.menu?.isOpen) this.menu.close();
          this.toolrail.choose(name.slice(5), true);
        }
    }
  }

  /** Alt+↑ / Alt+↓: the sheet before or after the one on show; past the ends, back to the machine. */
  stepSheet(d) {
    if (this.replay.open || this.loading) return;
    const live = livePages(this.state).map(({ pg }) => pg.idx);
    const at = live.indexOf(this.viewPage);
    const to = live[at + d];
    if (to == null) { this.ui.hint(d < 0 ? 'That’s the first sheet' : 'That’s the last sheet', 'sheets', 1400); return; }
    if (to === this.state.page) { this.ensureCarriageView(true); this.pagestack.update(); return; }
    this.browseSheet(to, false);
  }

  onPaste(text) {
    if (this.loading || this.replay.open) return;
    this.lcd.flush();
    this.autotype.start(text, { wpm: this.prefs.autoWpm });
  }

  onAltClick(sx, sy) {
    if (this.loading || this.replay.open) return;
    const S = this.state;
    if (this.viewPage !== S.page || this.viewCarbon) return;
    const p = this.camera.screenToPage(sx, sy);
    const pg = S.pages[S.page];
    if (p.x < 0 || p.y < 0 || p.x > pg.w || p.y > pg.h) return;
    const pitch = pitchOf(S);
    const col = Math.floor(p.x / pitch);
    const half = Math.round((p.y + 3.5 - S.y0) / HALF_PT);
    this.onIntent({ type: 'moveTo', col, half });
  }

  noteTyping() {
    const now = performance.now();
    if (!this.typingSince || now - this.lastTyping > 2500) this.typingSince = now;
    this.lastTyping = now;
    if (now - this.typingSince > 3000) document.body.classList.add('typing-quiet');
  }

  wakeUi() {
    this.typingSince = 0;
    document.body.classList.remove('typing-quiet');
  }

  /** Save and mute state live in the top bar. */
  updateBadges() {
    this.hud.setBadge('');
    this.topbar?.refresh();
  }

  onLookChange(looking) {
    const other = this.viewPage !== this.state.page || this.viewCarbon;
    this.hud.setPill(looking && !other && !this.replay.open, 'Back to carriage');
    if (!this.loading) this.saveCam();
  }

  onZoom(k, transient) {
    const dpr = window.devicePixelRatio || 1;
    this.surface.setZoom(k, dpr, transient);
    const g = $('#ghost');
    const pg = this.state.pages[this.viewPage];
    if (pg) { g.style.width = `${pg.w * k}px`; g.style.height = `${pg.h * k}px`; }
    this.reaim();
    this.hammer.zoomed();
    this.hud.layout();
    this.zoombar?.refresh();
    if (!transient && !this.loading) this.saveCam();
  }

  onImpactVisual() { this.flexFrames = 1; }

  onSurfaceIdle() { /* hook for tests */ }

  // ── frame loop ──────────────────────────────────────────────────────
  frame(now) {
    const t0 = performance.now();
    try {
      this.machine.tick(now);
      this.replay.frame(now);
      const flex = $('#flex');
      if (this.flexFrames > 0) { flex.style.transform = 'translate3d(0,0.3px,0)'; this.flexFrames--; this.flexOn = true; }
      else if (this.flexOn) { flex.style.transform = ''; this.flexOn = false; }
      if (this.camera.frame(now)) {
        const r = this.camera.visibleRect();
        const lv = this.lastVisible;
        if (!lv || Math.abs(lv.x - r.x) > 40 || Math.abs(lv.y - r.y) > 40 || Math.abs(lv.w - r.w) > 20) {
          this.lastVisible = r;
          this.surface.setVisible(r);
        }
      }
      this.machineView.frame(now);
      this.hammer.frame(now);
      this.hud.frame();
      this.debug.frame(now, performance.now() - t0);
    } catch (e) {
      console.error(e);
    }
    requestAnimationFrame((t) => this.frame(t));
  }
}

const app = new App();
window.__platen = app;
app.boot().catch((e) => {
  console.error(e);
  app.hud.hint('Something went wrong while loading. Reload to try again.', 'error', 60000);
});

void el;
