// Event types, the reducer, derived page state and checkpoints.
// The event log is the single source of truth: pages, ink, ribbon level and
// carriage position are all derived by replaying events through `step`.

import { hash32, clamp, mulberry32 } from './util.js';
import { machineById, fontSizeFor, PAPER_SIZES, PAPERS, composeAccent, isSpacingAccent, DEFAULT_MACHINE, togglesFor, propWidth, RIBBONS, STAMP_INKS, STAMP_STYLES } from './profiles.js';

export const SCHEMA_VERSION = 1;
export const LINE_PT = 12;
export const HALF_PT = 6;
export const MM = 72 / 25.4;
export const CHUNK_SIZE = 2000;
export const CHECKPOINT_EVERY = 500;
export const FLUID_DRY_MS = 1500;
/** Fluid brushed on by hand goes on thicker and takes longer to dry. */
export const BRUSH_DRY_MS = 6000;
/** Clogging: a letter's counters start filling after this many strikes, and are as full as they get by CLOG_FULL. */
export const CLOG_START = 100, CLOG_FULL = 900, CLOG_MAX = 0.9;
/** How clogged a letter is after n strikes since the type was last brushed (0..CLOG_MAX). */
export function clogLevel(n) { return n <= CLOG_START ? 0 : Math.min(CLOG_MAX, Math.round(((n - CLOG_START) / (CLOG_FULL - CLOG_START)) * 100) / 100); }
/** Baseline sits this far below the top of its line box. */
export const ASCENT_PT = 9;
/** How far past the bottom margin a line feed may go before the hard stop. */
export const OVERFEED_PT = 2 * LINE_PT;

export const DEFAULT_SETTINGS = {
  paperSize: 'A4',
  paper: 'bond',
  margins: { l: 25, r: 25, t: 25, b: 25 }, // mm
  lineSpacing: 1,
  tabs: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80],
  carbon: false,
  carbonColor: 'carbonBlue',
  preset: 'comfortable',
  overrides: {},
};

// ── Encoding: compact tuples for storage ───────────────────────────────
const KINDS = ['strike', 'space', 'back', 'return', 'tab', 'marginRelease', 'platen', 'moveTo', 'correct',
  'jam', 'unjam', 'machine', 'ribbonNew', 'ribbonColor', 'sheetNew', 'sheetReinsert', 'undo', 'config',
  'sheetDiscard', 'sheetRestore', 'shuttle', 'stain', 'draw', 'stamp', 'redact', 'fluid', 'erase', 'ctab', 'clean',
  'fold', 'crumple', 'iron', 'punch', 'burn', 'backingNew', 'backingOut'];
/** Marks left by things on the desk: coffee rings and drops, a splash, inky thumbprints, a fountain-pen blot. */
export const STAINS = ['ring', 'drop', 'splash', 'thumb', 'blot'];
/** 'side': the pencil held flat, shading with the side of the lead (it skips the dents: a rubbing). */
export const DRAW_TOOLS = ['pencil', 'pen', 'side'];
const r10 = (v) => Math.round(v * 10);
const KIND_CODE = Object.fromEntries(KINDS.map((k, i) => [k, i]));
const RIBBON_CODE = Object.fromEntries(RIBBONS.map((c, i) => [c, i]));

export function encodeEvent(e) {
  const c = KIND_CODE[e.k];
  switch (e.k) {
    case 'strike': return e.d ? [e.t, c, e.ch, e.m, RIBBON_CODE[e.ribbon] ?? 0, Math.round(e.p * 100), e.seed, 1]
      : [e.t, c, e.ch, e.m, RIBBON_CODE[e.ribbon] ?? 0, Math.round(e.p * 100), e.seed];
    case 'ribbonNew': return e.c ? [e.t, c, e.c] : [e.t, c];
    case 'platen': return [e.t, c, e.halfLines];
    case 'moveTo': return [e.t, c, e.col, e.halfLine];
    case 'correct': return [e.t, c, e.mode];
    case 'machine': return [e.t, c, e.m];
    case 'ribbonColor': return [e.t, c, e.c];
    case 'sheetNew': return [e.t, c, e.paper, e.size || 'A4'];
    case 'sheetReinsert': return [e.t, c, e.page, e.halfLine];
    case 'config': return [e.t, c, e.c];
    case 'sheetDiscard': return e.to != null ? [e.t, c, e.page, e.paper || 'bond', e.size || 'A4', e.to] : [e.t, c, e.page, e.paper || 'bond', e.size || 'A4'];
    case 'sheetRestore': return [e.t, c, e.page];
    case 'shuttle': return [e.t, c, e.f];
    case 'stain': return [e.t, c, e.s, r10(e.x), r10(e.y), r10(e.r), Math.round((e.a || 0) * 100), Math.round((e.v ?? 1) * 100), e.seed >>> 0];
    case 'draw': {
      // Points as tenths of a point, each one relative to the last.
      const d = [];
      let px = 0, py = 0;
      for (let i = 0; i < e.pts.length; i += 2) {
        const x = r10(e.pts[i]), y = r10(e.pts[i + 1]);
        d.push(x - px, y - py); px = x; py = y;
      }
      return [e.t, c, e.tool, d];
    }
    case 'stamp': return [e.t, c, e.st, e.lines.join('\n'), e.c, r10(e.x), r10(e.y), Math.round((e.a || 0) * 1000), Math.round((e.sz ?? 1) * 100), e.seed >>> 0];
    case 'redact': return [e.t, c, e.st, e.r.map(r10), e.seed >>> 0];
    case 'fluid': case 'erase': return [e.t, c, e.r.map(r10), e.seed >>> 0];
    case 'ctab': return [e.t, c, e.on ? 1 : 0];
    case 'fold': return [e.t, c, e.page, e.n, e.seed >>> 0];
    case 'crumple': case 'punch': case 'burn': return [e.t, c, e.page, e.seed >>> 0];
    case 'backingNew': return [e.t, c, e.on === false ? 0 : 1];
    case 'backingOut': return [e.t, c, e.size || 'A4'];
    case 'iron': return [e.t, c, e.page];
    default: return [e.t, c];
  }
}

export function decodeEvent(a) {
  const k = KINDS[a[1]];
  const t = a[0];
  switch (k) {
    case 'strike': {
      const e = { t, k, ch: a[2], m: a[3], ribbon: RIBBONS[a[4]] || 'black', p: a[5] / 100, seed: a[6] >>> 0 };
      if (a[7]) e.d = 1;
      return e;
    }
    case 'platen': return { t, k, halfLines: a[2] };
    case 'moveTo': return { t, k, col: a[2], halfLine: a[3] };
    case 'correct': return { t, k, mode: a[2] };
    case 'machine': return { t, k, m: a[2] };
    case 'ribbonColor': return { t, k, c: a[2] };
    case 'ribbonNew': return a[2] ? { t, k, c: a[2] } : { t, k };
    case 'sheetNew': return { t, k, paper: a[2], size: a[3] };
    case 'sheetReinsert': return { t, k, page: a[2], halfLine: a[3] };
    case 'config': return { t, k, c: a[2] };
    case 'sheetDiscard': { const e = { t, k, page: a[2], paper: a[3], size: a[4] }; if (a[5] != null) e.to = a[5]; return e; }
    case 'sheetRestore': return { t, k, page: a[2] };
    case 'shuttle': return { t, k, f: a[2] };
    case 'stain': return { t, k, s: a[2], x: a[3] / 10, y: a[4] / 10, r: a[5] / 10, a: a[6] / 100, v: a[7] / 100, seed: a[8] >>> 0 };
    case 'draw': {
      const pts = [];
      let x = 0, y = 0;
      const d = Array.isArray(a[3]) ? a[3] : [];
      for (let i = 0; i + 1 < d.length; i += 2) { x += d[i]; y += d[i + 1]; pts.push(x / 10, y / 10); }
      return { t, k, tool: a[2], pts };
    }
    case 'stamp': return { t, k, st: a[2], lines: String(a[3] ?? '').split('\n'), c: a[4], x: a[5] / 10, y: a[6] / 10, a: a[7] / 1000, sz: a[8] / 100, seed: a[9] >>> 0 };
    case 'redact': return { t, k, st: a[2], r: (Array.isArray(a[3]) ? a[3] : []).map((v) => v / 10), seed: a[4] >>> 0 };
    case 'fluid': case 'erase': return { t, k, r: (Array.isArray(a[2]) ? a[2] : []).map((v) => v / 10), seed: a[3] >>> 0 };
    case 'ctab': return { t, k, on: !!a[2] };
    case 'fold': return { t, k, page: a[2], n: a[3], seed: a[4] >>> 0 };
    case 'crumple': case 'punch': case 'burn': return { t, k, page: a[2], seed: a[3] >>> 0 };
    case 'backingNew': return { t, k, on: a[2] !== 0 };
    case 'backingOut': return { t, k, size: a[2] };
    case 'iron': return { t, k, page: a[2] };
    default: return { t, k };
  }
}

/** Migration hook: bring an older document up to SCHEMA_VERSION. */
export function migrateDoc(doc) {
  if (!doc.v) doc.v = 1;
  // v1 is current. Future: if (doc.v === 1) { ...; doc.v = 2; }
  doc.settings = { ...DEFAULT_SETTINGS, ...(doc.settings || {}), margins: { ...DEFAULT_SETTINGS.margins, ...(doc.settings?.margins || {}) } };
  return doc;
}

const UNDOABLE = new Set(['strike', 'space', 'back', 'return', 'tab', 'platen', 'moveTo', 'correct', 'machine',
  'ribbonNew', 'ribbonColor', 'sheetNew', 'sheetReinsert', 'sheetDiscard', 'sheetRestore', 'shuttle', 'stain', 'draw', 'stamp', 'redact',
  'fluid', 'erase', 'clean']);
/**
 * What happened to the paper itself: folded (cr), crumpled (cm), ironed (ir), punched (ph).
 * These are physical, so they can't be undone; a sheet keeps them for good.
 */
export const PAPER_KINDS = new Set(['cr', 'cm', 'ir', 'ph']);
/** Marks that aren't type: they sit on the paper but never on a line of text. */
const isPropMark = (mk) => mk.k === 'st' || mk.k === 'd' || mk.k === 'sp' || mk.k === 'rd' || PAPER_KINDS.has(mk.k);
/** Pages an event that names a page applies to: one sheet, or every sheet still in the document (-1). */
function pagesFor(S, page) {
  if (page === -1) return S.pages.filter((pg, i) => !S.discarded[i]);
  const pg = S.pages[page];
  return pg ? [pg] : [];
}
/** Has this sheet been punched (or come punched)? */
export function isPunched(pg) { return !!PAPERS[pg.paper]?.holes || pg.marks.some((m) => m.k === 'ph'); }
export const REDACT_STYLES = ['marker', 'tape'];

/** A generous box around a stamp (any rotation), from its wording and size. */
export function stampExtent(lines, sz) {
  const F = 19 * sz;
  const n = Math.max(...lines.map((l) => (l === '@date' ? 11 : l.length)), 1);
  const w = n * F * 0.74 + F * 1.9, h = lines.length * F * 1.15 + F * 1.3;
  return Math.hypot(w, h) / 2 + 6;
}

// ── Document creation ──────────────────────────────────────────────────

export function createDoc({ id, title, machine = DEFAULT_MACHINE, settings = {}, seed, created = Date.now() }) {
  const s = { ...DEFAULT_SETTINGS, ...settings, margins: { ...DEFAULT_SETTINGS.margins, ...(settings.margins || {}) } };
  const doc = {
    id, title, created, updated: created, v: SCHEMA_VERSION,
    seed: seed >>> 0, settings: s, machine,
    events: [
      { t: 0, k: 'config', c: configFromSettings(s, togglesFor(s)) },
      { t: 0, k: 'machine', m: machine },
      { t: 0, k: 'sheetNew', paper: s.paper, size: s.paperSize },
    ],
  };
  doc.base = doc.events.length;
  return doc;
}

/** The part of the settings that affects rendering, as recorded in config events. */
export function configFromSettings(s, toggles) {
  return {
    margins: { ...s.margins }, lineSpacing: s.lineSpacing, tabs: [...s.tabs],
    imp: toggles ? toggles.imperfection : undefined, wear: toggles ? toggles.wear : undefined,
    clog: toggles ? !!toggles.clog : undefined,
  };
}

// ── State ──────────────────────────────────────────────────────────────

function initState() {
  return {
    pages: [], page: -1, x: 0, half: 0, y0: 0,
    m: DEFAULT_MACHINE, pitch: {}, ribbon: 'black', ink: {}, spool: {},
    cfg: { margins: { ...DEFAULT_SETTINGS.margins }, lineSpacing: 1, tabs: [...DEFAULT_SETTINGS.tabs], imp: 0.8, wear: 'gentle' },
    bellRung: false, mr: false, jammed: false, lastT: 0, discarded: {}, face: 0, lst: 0,
    lash: null, far: 0, ctab: false, clog: {},
    burnt: {}, ribbonAt: {}, backingAt: null, // no backing sheet unless one's put in
    stats: { strikes: 0, corrections: 0, jams: 0, undos: 0 },
  };
}

function cloneScalar(S) {
  return {
    page: S.page, x: S.x, half: S.half, y0: S.y0, m: S.m, pitch: { ...S.pitch }, ribbon: S.ribbon, ink: { ...S.ink }, spool: { ...S.spool },
    cfg: { ...S.cfg, margins: { ...S.cfg.margins }, tabs: [...S.cfg.tabs] },
    bellRung: S.bellRung, mr: S.mr, jammed: S.jammed, lastT: S.lastT, stats: { ...S.stats }, discarded: { ...S.discarded },
    face: S.face, lst: S.lst, lash: S.lash ? { ...S.lash } : null, far: S.far,
    ctab: S.ctab, clog: Object.fromEntries(Object.entries(S.clog || {}).map(([m, c]) => [m, { ...c }])),
    burnt: { ...S.burnt }, ribbonAt: { ...S.ribbonAt }, backingAt: S.backingAt,
  };
}

// ── Geometry helpers ───────────────────────────────────────────────────

export function cpiOf(S, m = S.m) { return S.pitch[m] || machineById(m).pitchCpi; }
export function pitchOf(S, m = S.m) { return 72 / cpiOf(S, m); }
export function curPage(S) { return S.pages[S.page]; }
export function baselineY(S, half = S.half) { return S.y0 + half * HALF_PT; }
export function leftX(S, m = S.m) {
  // Proportional escapement has no column grid: the margin sits exactly where it was set.
  if (machineById(m).proportional) return S.cfg.margins.l * MM;
  const p = pitchOf(S, m);
  return Math.round((S.cfg.margins.l * MM) / p) * p;
}
export function leftCol(S, m = S.m) { return Math.round(leftX(S, m) / pitchOf(S, m)); }
export function rightCol(S, m = S.m) {
  const pg = curPage(S);
  const w = pg ? pg.w : PAPER_SIZES.A4.w;
  return Math.floor((w - S.cfg.margins.r * MM) / pitchOf(S, m));
}
export function pageCols(S, m = S.m) {
  const pg = curPage(S);
  return Math.floor((pg ? pg.w : PAPER_SIZES.A4.w) / pitchOf(S, m)) - 1;
}
export function colOf(S, x = S.x, m = S.m) { return Math.round(x / pitchOf(S, m)); }
export function bellCol(S) { return rightCol(S) - machineById(S.m).mechanics.bellColsBeforeMargin; }
export function bottomLimit(S) { const pg = curPage(S); return pg.h - S.cfg.margins.b * MM; }
export function hardStopY(S) { const pg = curPage(S); return Math.min(bottomLimit(S) + OVERFEED_PT, pg.h - 4); }
export function minHalf(S) { return Math.ceil((4 + ASCENT_PT * 0.3 - S.y0) / HALF_PT); }
export function maxHalf(S) { return Math.floor((hardStopY(S) - S.y0) / HALF_PT); }
export function lineStep(S) { return Math.round(S.cfg.lineSpacing * 2); }

/** Advance width of a strike mark in points (proportional machines store it). */
export function markW(mk) { return mk.w || 72 / (mk.cpi || 10); }

/**
 * How far Backspace moves: one pitch, or on a proportional machine the width
 * of the character that ends right at the carriage.
 */
function backDelta(S) {
  const p = pitchOf(S);
  if (!machineById(S.m).proportional) return p;
  const pg = curPage(S);
  if (!pg) return p;
  const y = baselineY(S);
  for (let i = pg.marks.length - 1; i >= 0; i--) {
    const mk = pg.marks[i];
    if (mk.k === 's' && !mk.d && Math.abs(mk.y - y) < 0.01 && Math.abs(mk.x + markW(mk) - S.x) < 0.05) return markW(mk);
  }
  return p;
}

/** Deterministic 0..1 from the document seed and some context. */
function chance(...parts) { return mulberry32(hash32(...parts))(); }

// ── Registration slack ─────────────────────────────────────────────────
// Moving the carriage back, or rolling the platen, never returns it to
// exactly the same spot: the escapement rack and the platen ratchet have
// play. Strikes over ground already typed land slightly off (S.lash, in
// points). Moving on into fresh paper re-seats the escapement.

function slackOf(m) {
  const p = machineById(m);
  return p.mechanics.slackPt || (p.kind === 'element' || p.kind === 'daisy' ? [0.12, 0.06] : [0.9, 0.4]);
}

/** Pick a new deterministic misregistration after a backward or vertical move. */
function loosen(S, docSeed, ev, axes) {
  const [sx, sy] = slackOf(S.m);
  const k = 0.5 + 0.5 * (S.cfg.imp ?? 0.8);
  const r = mulberry32(hash32(docSeed, 'lash', ev.t, Math.round(S.x * 10), S.half, S.page));
  const mag = (v) => (r() < 0.5 ? -1 : 1) * v * k * (0.5 + 0.5 * r());
  const prev = S.lash || { x: 0, y: 0 };
  S.lash = { x: axes.x ? mag(sx) : prev.x, y: axes.y ? mag(sy) : prev.y };
}

/** After a forward move: past everything typed on this line, the escapement is seated again. */
function settle(S) {
  if (S.x < S.far - 0.01) return;
  S.far = S.x;
  if (S.lash) S.lash = S.lash.y ? { x: 0, y: S.lash.y } : null;
}

/** Right edge of what's already typed on the carriage's line. */
function lineFar(S) {
  const pg = curPage(S);
  const y = baselineY(S);
  let far = S.x;
  if (pg) for (const mk of pg.marks) if (mk.k === 's' && Math.abs(mk.y - y) < 0.01) far = Math.max(far, mk.x + markW(mk));
  return far;
}

/** The ribbon colours a machine can print with right now: its spool, plus red on two-colour ribbons. */
export function ribbonChoices(S, m = S.m) {
  const main = S.spool[m] || 'black';
  return machineById(m).ink.colors.includes('red') ? [main, 'red'] : [main];
}

function topY0(S, pg) { return S.cfg.margins.t * MM + ASCENT_PT - (pg ? 0 : 0); }

function makePage(S, ev, idx, docSeed) {
  const size = PAPER_SIZES[ev.size] || PAPER_SIZES.A4;
  const pg = {
    idx, paper: PAPERS[ev.paper] ? ev.paper : 'bond', size: PAPER_SIZES[ev.size] ? ev.size : 'A4',
    w: size.w, h: size.h, seed: hash32(docSeed, 'page', idx), y0: 0, marks: [],
  };
  pg.y0 = topY0(S, pg);
  return pg;
}

// ── The reducer ────────────────────────────────────────────────────────

function advance(S, pitch, fx) {
  const before = colOf(S);
  S.x += pitch;
  const after = colOf(S);
  const bc = bellCol(S);
  if (!S.bellRung && after >= bc && before < bc) { S.bellRung = true; fx.bell = true; }
  settle(S);
}

function lineMarks(pg, y) {
  const out = [];
  for (const mk of pg.marks) if (!isPropMark(mk) && Math.abs(mk.y - y) < 0.01) out.push(mk);
  return out;
}

/** Occupancy of a line: Map xKey -> stack of {ch, i}; whited-out and lifted cells are removed. */
function lineCells(pg, y) {
  const cells = new Map();
  const key = (x) => Math.round(x * 10);
  for (const mk of lineMarks(pg, y)) {
    if (mk.k === 's' && mk.ct) {
      // Correction-tab powder over a letter hides it.
      cells.delete(key(mk.x));
    } else if (mk.k === 's') {
      const kx = key(mk.x);
      if (!cells.has(kx)) cells.set(kx, []);
      cells.get(kx).push({ ch: mk.ch, i: mk.i, x: mk.x, cpi: mk.cpi, w: mk.w });
    } else if (mk.k === 'f' || mk.k === 'er') {
      // Brushed fluid and erasures end where the next letter starts; keyboard fluid keeps its old reach.
      const end = mk.brush || mk.k === 'er' ? key(mk.x1) - 1 : key(mk.x1) + 1;
      for (const [kx] of [...cells]) if (kx >= key(mk.x0) - 1 && (mk.brush || mk.k === 'er' ? kx < end : kx <= end)) cells.delete(kx);
    } else if (mk.k === 'l' && mk.target >= 0) {
      const kx = key(mk.x);
      const st = cells.get(kx);
      if (st) { const j = st.findIndex((c) => c.i === mk.target); if (j >= 0) st.splice(j, 1); if (!st.length) cells.delete(kx); }
    }
  }
  return cells;
}

/**
 * The word just left of the carriage: { x0, x1, n } in points, n = letters.
 * Works on cell extents, so it handles proportional spacing too.
 */
function findWordLeft(S) {
  const pg = curPage(S);
  const y = baselineY(S);
  const cells = lineCells(pg, y);
  const lx = S.mr ? 0 : leftX(S);
  const occ = [];
  for (const st of cells.values()) {
    if (!st.length) continue;
    const top = st[st.length - 1];
    if (!top.ch.trim()) continue;
    const w = top.w || 72 / (top.cpi || 10);
    if (top.x >= lx - 0.01 && top.x + w <= S.x + 0.05) occ.push({ x: top.x, w });
  }
  if (!occ.length) return null;
  occ.sort((a, b) => a.x - b.x);
  let j = occ.length - 1;
  const x1 = occ[j].x + occ[j].w;
  while (j > 0 && Math.abs(occ[j - 1].x + occ[j - 1].w - occ[j].x) < occ[j].w * 0.3) j--;
  return { x0: occ[j].x, x1, n: occ.length - j };
}

/**
 * Apply one (effective) event to the state. Mutates S, returns an effects
 * object describing what changed (used by renderers and sound).
 */
export function step(S, ev, docSeed) {
  const fx = { k: ev.k };
  S.lastT = Math.max(S.lastT, ev.t || 0);
  switch (ev.k) {
    case 'config': {
      const c = ev.c || {};
      if (c.margins) S.cfg.margins = { ...S.cfg.margins, ...c.margins };
      if (c.lineSpacing) S.cfg.lineSpacing = c.lineSpacing;
      if (c.tabs) S.cfg.tabs = [...c.tabs];
      if (c.imp != null) S.cfg.imp = c.imp;
      if (c.wear) S.cfg.wear = c.wear;
      if (c.clog != null) S.cfg.clog = !!c.clog;
      if (c.pitch) {
        for (const [m, cpi] of Object.entries(c.pitch)) {
          S.pitch[m] = cpi;
          if (m === S.m) S.x = Math.round(S.x / (72 / cpi)) * (72 / cpi);
        }
      }
      fx.config = true;
      break;
    }
    case 'machine': {
      S.m = ev.m;
      const prof = machineById(S.m);
      if (!prof.proportional) {
        const p = pitchOf(S);
        S.x = Math.round(S.x / p) * p;
      }
      if (!ribbonChoices(S).includes(S.ribbon)) S.ribbon = ribbonChoices(S)[0];
      if (S.ink[S.m] == null) S.ink[S.m] = 1;
      fx.machine = true;
      break;
    }
    case 'strike': {
      const pg = curPage(S);
      const m = ev.m || S.m;
      const prof = machineById(m);
      const cpi = cpiOf(S, m);
      const y = baselineY(S);
      if (S.ink[m] == null) S.ink[m] = 1;
      const mark = {
        k: 's', i: pg.marks.length, ch: ev.ch, m, cpi, x: S.x, y, rb: ev.ribbon || 'black',
        p: ev.p ?? 1, seed: ev.seed >>> 0, rl: S.ink[m], imp: S.cfg.imp, t: ev.t, d: ev.d ? 1 : 0, smear: 0,
      };
      const pw = propWidth(prof, ev.ch);
      if (pw) mark.w = pw;
      if (prof.faces && S.face) mark.f = S.face;
      const mech = prof.mechanics;
      const imp = S.cfg.imp ?? 0.8;
      // A loose segment: strikes in quick succession land out of line.
      if (mech.rush && !ev.d && S.lst > 0) {
        const dt = ev.t - S.lst;
        if (dt >= 0 && dt < mech.rush.ms) {
          const k = (1 - dt / mech.rush.ms) * imp;
          const r = mulberry32(hash32(ev.seed, 'rush'));
          mark.ox = (r() * 2 - 1) * mech.rush.xPt * k;
          mark.oy = (r() * 2 - 1) * mech.rush.yPt * k;
        }
      }
      // A shift that doesn't fully drop: the capital prints high, its top clipped.
      if (mech.shiftSlip && ev.ch !== ev.ch.toLowerCase() && chance(ev.seed, 'shift') < mech.shiftSlip * imp) mark.hs = 1;
      // Retyping over earlier strikes: the carriage sits a hair off where it was.
      if (S.lash) { mark.ox = (mark.ox || 0) + S.lash.x; mark.oy = (mark.oy || 0) + S.lash.y; }
      if (!ev.d) S.lst = ev.t;
      // A correction tab held in front of the ribbon: the letter strikes white powder instead of ink.
      if (S.ctab) { mark.ct = 1; S.stats.corrections++; }
      // Wet correction fluid under the strike smears the ink.
      for (let i = pg.marks.length - 1; i >= 0; i--) {
        const f = pg.marks[i];
        if (f.t != null && f.t < ev.t - BRUSH_DRY_MS) break;
        const tol = f.brush ? 0.06 : 0.01;
        if (f.k === 'f' && Math.abs(f.y - y) < 0.01 && S.x >= f.x0 - tol && S.x <= f.x1 + (f.brush ? -0.5 : 0.01)) {
          const dry = f.brush ? BRUSH_DRY_MS : FLUID_DRY_MS;
          if (ev.t - f.t < dry) { mark.smear = Math.max(mark.smear, 1 - (ev.t - f.t) / dry); if (f.brush) mark.wet = 1; }
        }
      }
      // Ink and paper dust pack into the type: letters with closed shapes (e, a, o…) slowly fill in.
      if (S.cfg.clog && !mark.ct && ev.ch.trim()) {
        const c = S.clog[m] || (S.clog[m] = {});
        const n = (c[ev.ch] || 0) + 1;
        c[ev.ch] = n;
        const lv = clogLevel(n);
        if (lv > 0) mark.cl = lv;
      }
      pg.marks.push(mark);
      const wear = { full: 1, gentle: 0.5, off: 0 }[S.cfg.wear] ?? 0.5;
      if (!mark.ct) S.ink[m] = Math.max(prof.ink.ribbonFloor, S.ink[m] - prof.ink.ribbonWearRate * wear);
      S.stats.strikes++;
      fx.mark = mark; fx.page = S.page;
      if (!ev.d) advance(S, pw || 72 / cpi, fx);
      break;
    }
    case 'space': advance(S, pitchOf(S), fx); break;
    case 'shuttle': S.face = ev.f ? 1 : 0; fx.face = S.face; break;
    case 'stain': {
      const pg = S.pages[S.page];
      if (!pg || !STAINS.includes(ev.s) || !(ev.r > 0) || !Number.isFinite(ev.x) || !Number.isFinite(ev.y)) { fx.noop = true; break; }
      const mark = { k: 'st', i: pg.marks.length, s: ev.s, x: ev.x, y: ev.y, r: Math.min(ev.r, 200), a: ev.a || 0, v: clamp(ev.v ?? 1, 0, 1), seed: ev.seed >>> 0, t: ev.t };
      // Inky fingers carry the colour of the ribbon just fitted.
      if (ev.s === 'thumb') mark.rb = S.spool[S.m] || 'black';
      pg.marks.push(mark);
      fx.mark = mark; fx.page = S.page;
      break;
    }
    case 'stamp': {
      const pg = S.pages[S.page];
      const lines = Array.isArray(ev.lines) ? ev.lines.map((l) => String(l).slice(0, 40)).filter((l) => l.length).slice(0, 3) : [];
      if (!pg || !lines.length || !STAMP_STYLES.includes(ev.st) || !STAMP_INKS[ev.c] || !Number.isFinite(ev.x) || !Number.isFinite(ev.y)) { fx.noop = true; break; }
      // Rounded as they're stored, so a reloaded document is identical to the live one.
      const sz = clamp(Math.round((ev.sz ?? 1) * 100) / 100, 0.3, 2.5);
      const x = Math.round(ev.x * 10) / 10, y = Math.round(ev.y * 10) / 10, a = Math.round((ev.a || 0) * 1000) / 1000;
      const e = stampExtent(lines, sz);
      const mark = { k: 'sp', i: pg.marks.length, st: ev.st, lines, c: ev.c, x, y, a, sz, seed: ev.seed >>> 0, t: ev.t,
        bb: { x: x - e, y: y - e, w: e * 2, h: e * 2 } };
      pg.marks.push(mark);
      fx.mark = mark; fx.page = S.page;
      break;
    }
    case 'redact': {
      const pg = S.pages[S.page];
      const r = Array.isArray(ev.r) ? ev.r.map((v) => Math.round(v * 10) / 10) : null;
      if (!pg || !REDACT_STYLES.includes(ev.st) || !r || !r.length || r.length % 4 || r.length > 400 || !r.every(Number.isFinite)) { fx.noop = true; break; }
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < r.length; i += 4) { x0 = Math.min(x0, r[i]); y0 = Math.min(y0, r[i + 1]); x1 = Math.max(x1, r[i + 2]); y1 = Math.max(y1, r[i + 3]); }
      const pad = 3;
      const mark = { k: 'rd', i: pg.marks.length, st: ev.st, r, x: r[0], y: r[1], seed: ev.seed >>> 0, t: ev.t,
        bb: { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 } };
      pg.marks.push(mark);
      fx.mark = mark; fx.page = S.page;
      break;
    }
    case 'fluid': case 'erase': {
      // Fluid brushed on, or an eraser rubbed through the shield: [x0, x1, baseline] per line.
      const pg = S.pages[S.page];
      const r = Array.isArray(ev.r) ? ev.r.map((v) => Math.round(v * 10) / 10) : null;
      if (!pg || !r || !r.length || r.length % 3 || r.length > 300 || !r.every(Number.isFinite)) { fx.noop = true; break; }
      const marks = [];
      for (let i = 0; i < r.length; i += 3) {
        const x0 = Math.min(r[i], r[i + 1]), x1 = Math.max(r[i], r[i + 1]);
        if (x1 - x0 < 0.5 || x1 - x0 > pg.w) continue;
        // Stored to a tenth of a point: put it back exactly on its half-line, where the type is.
        r[i + 2] = pg.y0 + Math.round((r[i + 2] - pg.y0) / HALF_PT) * HALF_PT;
        const mark = ev.k === 'fluid'
          ? { k: 'f', i: pg.marks.length, x0, x1, y: r[i + 2], seed: hash32(ev.seed, i), t: ev.t, m: S.m, cpi: cpiOf(S), brush: 1 }
          : { k: 'er', i: pg.marks.length, x0, x1, y: r[i + 2], seed: hash32(ev.seed, i), t: ev.t };
        pg.marks.push(mark);
        marks.push(mark);
      }
      if (!marks.length) { fx.noop = true; break; }
      S.stats.corrections++;
      fx.mark = marks[0]; fx.marks = marks; fx.page = S.page;
      break;
    }
    case 'ctab': S.ctab = !!ev.on; fx.ctab = S.ctab; break;
    case 'clean': S.clog[S.m] = {}; fx.clean = true; break;
    case 'fold': case 'crumple': case 'iron': case 'punch': {
      const kind = { fold: 'cr', crumple: 'cm', iron: 'ir', punch: 'ph' }[ev.k];
      const pages = pagesFor(S, ev.page).filter((pg) => ev.k !== 'punch' || !isPunched(pg));
      if (!pages.length || (ev.k === 'fold' && !(ev.n >= 2 && ev.n <= 4))) { fx.noop = true; break; }
      for (const pg of pages) {
        const mark = { k: kind, i: pg.marks.length, t: ev.t, bb: { x: 0, y: 0, w: pg.w, h: pg.h } };
        if (ev.k !== 'iron') mark.seed = hash32(ev.seed >>> 0, pg.idx);
        if (ev.k === 'fold') mark.n = ev.n;
        pg.marks.push(mark);
      }
      fx.paper = ev.k; fx.pages = pages.map((pg) => pg.idx);
      break;
    }
    case 'draw': {
      const pg = S.pages[S.page];
      const p = ev.pts;
      if (!pg || !DRAW_TOOLS.includes(ev.tool) || !Array.isArray(p) || p.length < 2 || p.length % 2) { fx.noop = true; break; }
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
      const pad = ev.tool === 'side' ? 6 : 4;
      const mark = { k: 'd', i: pg.marks.length, tool: ev.tool, pts: p, x: p[0], y: p[1], seed: hash32(ev.t, p.length, 'draw'), t: ev.t,
        bb: { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 } };
      pg.marks.push(mark);
      fx.mark = mark; fx.page = S.page;
      break;
    }
    case 'back': {
      const p = backDelta(S);
      const lx = leftX(S);
      let nx = S.x - p;
      if (!S.mr && nx < lx - 0.01) nx = Math.min(S.x, lx);
      const x0 = S.x;
      S.x = Math.max(0, nx);
      if (S.x < x0 - 0.01) loosen(S, docSeed, ev, { x: true });
      break;
    }
    case 'return': {
      fx.fromX = S.x;
      S.x = leftX(S);
      let stepH = lineStep(S);
      // Worn line-space pawl: now and then the paper advances half a line short.
      const slip = machineById(S.m).mechanics.lineSlip;
      if (slip && stepH > 1 && chance(docSeed, 'slip', ev.t, S.page, S.half) < slip * (S.cfg.imp ?? 0.8)) { stepH -= 1; fx.slip = true; }
      S.half = Math.min(S.half + stepH, Math.max(S.half, maxHalf(S)));
      S.lash = null; S.far = lineFar(S);
      S.bellRung = false; S.mr = false;
      break;
    }
    case 'tab': {
      const lc = leftCol(S);
      const c = colOf(S);
      const stop = S.cfg.tabs.map((t) => lc + t).find((t) => t > c && t < rightCol(S));
      if (stop != null) { const before = c; S.x = stop * pitchOf(S); const bc = bellCol(S); if (!S.bellRung && stop >= bc && before < bc) { S.bellRung = true; fx.bell = true; } settle(S); }
      break;
    }
    case 'marginRelease': S.mr = true; break;
    case 'platen': {
      const h0 = S.half;
      S.half = clamp(S.half + ev.halfLines, minHalf(S), maxHalf(S));
      if (S.half !== h0) { S.far = lineFar(S); loosen(S, docSeed, ev, { y: true }); }
      break;
    }
    case 'moveTo': {
      const p = pitchOf(S);
      const newLine = ev.halfLine !== S.half;
      const x0 = S.x;
      S.x = Math.max(0, ev.col * p);
      S.half = clamp(ev.halfLine, minHalf(S), maxHalf(S));
      if (newLine) S.bellRung = colOf(S) >= bellCol(S);
      if (newLine) { S.far = lineFar(S); loosen(S, docSeed, ev, { x: true, y: true }); settle(S); }
      else if (S.x < x0 - 0.01) loosen(S, docSeed, ev, { x: true });
      else settle(S);
      break;
    }
    case 'correct': {
      const pg = curPage(S);
      const y = baselineY(S);
      const seed = hash32(ev.t, S.x, y, S.page, ev.mode);
      S.stats.corrections++;
      if (ev.mode === 'fluidWord') {
        const w = findWordLeft(S);
        if (!w) { fx.noop = true; break; }
        const mark = { k: 'f', i: pg.marks.length, x0: w.x0, x1: w.x1, y, seed, t: ev.t, m: S.m, cpi: cpiOf(S) };
        pg.marks.push(mark);
        S.x = w.x0;
        loosen(S, docSeed, ev, { x: true });
        fx.mark = mark; fx.page = S.page;
        break;
      }
      const p = backDelta(S);
      const lx = leftX(S);
      let nx = S.x - p;
      if (!S.mr && nx < lx - 0.01) nx = Math.min(S.x, lx);
      if (nx < S.x - 0.01) { S.x = Math.max(0, nx); loosen(S, docSeed, ev, { x: true }); }
      S.x = Math.max(0, nx);
      if (ev.mode === 'liftoff') {
        const cells = lineCells(pg, y);
        const st = cells.get(Math.round(S.x * 10));
        const tgt = st && st.length ? pg.marks[st[st.length - 1].i] : null;
        const mark = { k: 'l', i: pg.marks.length, x: S.x, y, seed, t: ev.t, target: tgt ? tgt.i : -1, m: S.m, cpi: cpiOf(S) };
        pg.marks.push(mark);
        fx.mark = mark; fx.page = S.page;
      } else {
        const mark = { k: 'f', i: pg.marks.length, x0: S.x, x1: S.x + p, y, seed, t: ev.t, m: S.m, cpi: cpiOf(S) };
        pg.marks.push(mark);
        fx.mark = mark; fx.page = S.page;
      }
      break;
    }
    case 'jam': S.jammed = true; S.stats.jams++; break;
    case 'unjam': S.jammed = false; break;
    case 'ribbonNew': {
      // A fresh ribbon, optionally in another colour.
      if (ev.c && ev.c !== 'red' && RIBBONS.includes(ev.c)) { S.spool[S.m] = ev.c; S.ribbon = ev.c; }
      S.ink[S.m] = 1;
      S.ribbonAt[S.m] = ev.t; // what's on the ribbon now starts here
      fx.ribbon = true;
      break;
    }
    case 'ribbonColor': {
      if (ribbonChoices(S).includes(ev.c)) S.ribbon = ev.c;
      break;
    }
    case 'sheetNew': {
      const idx = S.pages.length;
      const pg = makePage(S, ev, idx, docSeed);
      S.pages.push(pg);
      S.page = idx; S.y0 = pg.y0; S.half = 0; S.x = leftX(S); S.bellRung = false; S.mr = false;
      S.lash = null; S.far = S.x;
      fx.newSheet = idx; fx.page = idx;
      break;
    }
    case 'sheetReinsert': {
      const pg = S.pages[ev.page];
      if (!pg || S.discarded[ev.page]) { fx.noop = true; break; }
      S.page = ev.page; S.y0 = pg.y0; S.half = ev.halfLine; S.x = leftX(S); S.bellRung = false; S.mr = false;
      S.lash = null; S.far = lineFar(S);
      fx.reinsert = ev.page; fx.page = ev.page;
      break;
    }
    case 'backingNew': {
      // A fresh backing sheet behind the paper (what was pressed into the old one goes with it), or none.
      S.backingAt = ev.on === false ? null : ev.t;
      fx.backing = true;
      break;
    }
    case 'backingOut': {
      // The backing sheet taken out and put in the machine to look at: everything typed since it went
      // in is pressed into it, sheet over sheet. A fresh one goes in behind.
      if (S.backingAt == null) { fx.noop = true; break; }
      const impressed = backingLetters(S);
      const idx = S.pages.length;
      const pg = makePage(S, { paper: 'bond', size: ev.size }, idx, docSeed);
      Object.defineProperty(pg, 'impressed', { value: impressed, writable: true, configurable: true, enumerable: false });
      S.pages.push(pg);
      S.page = idx; S.y0 = pg.y0; S.half = 0; S.x = leftX(S); S.bellRung = false; S.mr = false;
      S.lash = null; S.far = S.x;
      S.backingAt = ev.t;
      fx.newSheet = idx; fx.page = idx; fx.backing = true;
      break;
    }
    case 'burn': {
      // Burnt: the sheet is gone (out of the document, and not in the bin). What it pressed into the
      // backing sheet stays there, and the ribbon still has every letter.
      if (!S.pages[ev.page] || S.burnt[ev.page]) { fx.noop = true; break; }
      S.burnt[ev.page] = true;
      fx.burnt = ev.page;
      if (S.discarded[ev.page]) break; // it was in the bin
      S.discarded[ev.page] = true;
      fx.discard = ev.page;
      if (ev.page === S.page) {
        const idx = S.pages.length;
        const prev = S.pages[ev.page];
        const pg = makePage(S, { paper: prev.paper, size: prev.size }, idx, docSeed);
        S.pages.push(pg);
        S.page = idx; S.y0 = pg.y0; S.half = 0; S.x = leftX(S); S.bellRung = false; S.mr = false;
        S.lash = null; S.far = S.x;
        fx.newSheet = idx; fx.page = idx;
      }
      break;
    }
    case 'sheetDiscard': {
      // Trash a sheet. Trashing the one in the machine pulls a fresh sheet in.
      if (!S.pages[ev.page] || S.discarded[ev.page]) { fx.noop = true; break; }
      S.discarded[ev.page] = true;
      fx.discard = ev.page;
      if (ev.page === S.page) {
        const back = ev.to != null && ev.to !== ev.page && S.pages[ev.to] && !S.discarded[ev.to] ? S.pages[ev.to] : null;
        if (back) {
          // A blank sheet was trashed: the carriage goes back to an earlier sheet, on the line after its text.
          let lastY = -Infinity;
          for (const m of back.marks) if (!isPropMark(m) && m.y > lastY) lastY = m.y;
          S.page = ev.to; S.y0 = back.y0;
          S.half = lastY === -Infinity ? 0 : Math.round((lastY - back.y0) / HALF_PT) + lineStep(S);
          S.half = clamp(S.half, minHalf(S), maxHalf(S));
          S.x = leftX(S); S.bellRung = false; S.mr = false;
          S.lash = null; S.far = lineFar(S);
          fx.reinsert = ev.to; fx.page = ev.to;
        } else {
          const idx = S.pages.length;
          const pg = makePage(S, ev, idx, docSeed);
          S.pages.push(pg);
          S.page = idx; S.y0 = pg.y0; S.half = 0; S.x = leftX(S); S.bellRung = false; S.mr = false;
          S.lash = null; S.far = S.x;
          fx.newSheet = idx; fx.page = idx;
        }
      }
      break;
    }
    case 'sheetRestore': {
      if (!S.discarded[ev.page] || S.burnt[ev.page]) { fx.noop = true; break; }
      delete S.discarded[ev.page];
      fx.restore = ev.page;
      break;
    }
  }
  return fx;
}

// ── Derivation: effective events, checkpoints, undo ───────────────────

export class Derivation {
  constructor(doc) {
    this.doc = doc;
    this.rebuild();
  }

  rebuild() {
    this.state = initState();
    this.eff = [];
    this.applied = 0;
    this.checkpoints = [];
    const evs = this.doc.events;
    for (let i = 0; i < evs.length; i++) this._ingest(i, true);
  }

  get base() { return this.doc.base || 3; }

  _snapshot() {
    const S = this.state;
    return { effLen: this.applied, s: cloneScalar(S), pagesLen: S.pages.length, marksLens: S.pages.map((p) => p.marks.length) };
  }

  _restore(cp) {
    const S = this.state;
    Object.assign(S, cloneScalar(cp.s));
    S.pages.length = cp.pagesLen;
    for (let i = 0; i < cp.pagesLen; i++) S.pages[i].marks.length = cp.marksLens[i];
    this.applied = cp.effLen;
  }

  _apply(ev) {
    const fx = step(this.state, ev, this.doc.seed);
    this.applied++;
    if (this.applied % CHECKPOINT_EVERY === 0) this.checkpoints.push(this._snapshot());
    return fx;
  }

  _ingest(i, silent) {
    const ev = this.doc.events[i];
    if (ev.k !== 'undo') {
      this.eff.push(i);
      return this._apply(ev);
    }
    // Undo: remove the last undoable effective event.
    let j = this.eff.length - 1;
    while (j >= 0) {
      const ri = this.eff[j];
      if (ri >= this.base && UNDOABLE.has(this.doc.events[ri].k)) break;
      j--;
    }
    if (j < 0) return { k: 'undo', noop: true };
    const removed = this.doc.events[this.eff[j]];
    const before = silent ? null : this.state.pages.map((p) => p.marks.slice(Math.max(0, p.marks.length - 4)));
    const beforePage = this.state.page;
    this.eff.splice(j, 1);
    // Rewind to the latest checkpoint at or before j, then replay.
    while (this.checkpoints.length && this.checkpoints[this.checkpoints.length - 1].effLen > j) this.checkpoints.pop();
    const cp = this.checkpoints[this.checkpoints.length - 1];
    if (cp) this._restore(cp);
    else { this.state = initState(); this.applied = 0; }
    for (let k = this.applied; k < this.eff.length; k++) this._apply(this.doc.events[this.eff[k]]);
    this.state.stats.undos++;
    const fx = { k: 'undo', removed };
    if (!silent) {
      // Marks that disappeared → regions to re-render.
      const dirty = [];
      before.forEach((tail, pi) => {
        const pg = this.state.pages[pi];
        for (const mk of tail) {
          if (!pg || !pg.marks[mk.i] || !sameMark(pg.marks[mk.i], mk)) dirty.push({ page: pi, mark: mk });
        }
      });
      fx.dirty = dirty;
      fx.pageChanged = beforePage !== this.state.page;
      fx.page = this.state.page;
    }
    return fx;
  }

  /** Append an event to the document and derive its effects. */
  append(ev) {
    this.doc.events.push(ev);
    return this._ingest(this.doc.events.length - 1, false);
  }

  /** Raw log index of the event Ctrl+Z would remove, or -1. */
  lastUndoableIndex() {
    for (let j = this.eff.length - 1; j >= 0; j--) {
      const ri = this.eff[j];
      if (ri >= this.base && UNDOABLE.has(this.doc.events[ri].k)) return ri;
    }
    return -1;
  }

  canUndo() {
    for (let j = this.eff.length - 1; j >= 0; j--) {
      const ri = this.eff[j];
      if (ri >= this.base && UNDOABLE.has(this.doc.events[ri].k)) return true;
    }
    return false;
  }

  findWordLeft() { return findWordLeft(this.state); }
  lineCellsAt(pageIdx, y) { return lineCells(this.state.pages[pageIdx], y); }
}

function sameMark(a, b) {
  return a.k === b.k && a.seed === b.seed && a.x === b.x && a.y === b.y && (a.ch || '') === (b.ch || '');
}

/**
 * Wipe what was put on some sheets, for good. Every letter struck on them is blanked, and every
 * stamp, drawing, stain, redaction or correction made on them is emptied, in place: the log keeps
 * its shape (so undo still lines up and the carriage and ribbon behave exactly as they did) but
 * none of their content survives. The sheets stay thrown away. Returns how many events changed.
 */
export function purgeSheets(doc, pages) {
  const gone = new Set(pages);
  if (!gone.size) return 0;
  // Replay the log to see which sheet each event landed on.
  const D = new Derivation({ ...doc, events: [] });
  let n = 0;
  for (const ev of doc.events) {
    const landed = D.state.page;
    D.append(ev);
    if (!gone.has(landed)) continue;
    switch (ev.k) {
      case 'strike': if (ev.ch !== ' ') { ev.ch = ' '; n++; } break;
      case 'stamp': ev.st = 'wiped'; ev.lines = []; n++; break;
      case 'draw': ev.pts = []; n++; break;
      case 'stain': ev.r = 0; n++; break;
      case 'redact': case 'fluid': case 'erase': ev.r = []; n++; break;
      default: break;
    }
  }
  return n;
}

/** Build a derivation for a prefix of the raw event log (used by replay seeking). */
export function derivePrefix(doc, n) {
  const sub = { ...doc, events: doc.events.slice(0, n) };
  return new Derivation(sub);
}

// ── Text reconstruction ────────────────────────────────────────────────

/** Visible characters of a page as lines of text (last strike in a cell wins; whited-out cells are blank). */
export function pageText(pg, leftMarginPt = 0) {
  const lines = new Map(); // yKey -> Map(xKey -> stack)
  const keyY = (y) => Math.round(y * 10);
  const keyX = (x) => Math.round(x * 10);
  for (const mk of pg.marks) {
    if (isPropMark(mk)) continue;
    const ly = keyY(mk.y);
    if (!lines.has(ly)) lines.set(ly, new Map());
    const cells = lines.get(ly);
    if (mk.k === 's' && mk.ct) {
      cells.delete(keyX(mk.x));
    } else if (mk.k === 's') {
      const kx = keyX(mk.x);
      if (!cells.has(kx)) cells.set(kx, []);
      cells.get(kx).push(mk);
    } else if (mk.k === 'f' || mk.k === 'er') {
      const exact = mk.brush || mk.k === 'er';
      for (const kx of [...cells.keys()]) if (kx >= keyX(mk.x0) - 1 && (exact ? kx < keyX(mk.x1) - 1 : kx <= keyX(mk.x1) + 1)) cells.delete(kx);
    } else if (mk.k === 'l' && mk.target >= 0) {
      const st = cells.get(keyX(mk.x));
      if (st) { const j = st.findIndex((s) => s.i === mk.target); if (j >= 0) st.splice(j, 1); }
    }
  }
  const ys = [...lines.keys()].filter((y) => [...lines.get(y).values()].some((s) => s.length)).sort((a, b) => a - b);
  if (!ys.length) return '';
  let minX = Infinity;
  const rows = ys.map((y) => {
    const cells = lines.get(y);
    const row = [];
    for (const st of cells.values()) {
      if (!st.length) continue;
      const top = st[st.length - 1];
      let ch = top.ch;
      // Dead-key overstrike: accent struck before the letter composes.
      if (st.length >= 2 && isSpacingAccent(st[st.length - 2].ch)) {
        const c = composeAccent(st[st.length - 2].ch, ch);
        if (c) ch = c;
      }
      minX = Math.min(minX, top.x);
      row.push({ x: top.x, cpi: top.cpi, w: top.w, ch });
    }
    return { y, row };
  });
  // Columns are measured in each strike's own pitch from the left margin, so mixed pitches line up.
  const baseX = Math.min(minX, leftMarginPt || minX);
  for (const r of rows) for (const c of r.row) c.col = Math.max(0, Math.round(((c.x - baseX) * c.cpi) / 72));
  const lc = 0;
  const out = [];
  let prevY = null;
  // Redaction bars: whatever sits under them never comes out as text.
  const reds = [];
  for (const mk of pg.marks) if (mk.k === 'rd') for (let i = 0; i < mk.r.length; i += 4) reds.push(mk.r.slice(i, i + 4));
  for (const { y, row } of rows) {
    if (reds.length) {
      const by = y / 10;
      for (const c of row) {
        const cx = c.x + (c.w || 72 / (c.cpi || 10)) / 2;
        if (reds.some((r) => by >= r[1] - 0.5 && by <= r[3] + 0.5 && cx >= r[0] && cx <= r[2])) c.ch = '█';
      }
    }
    if (prevY != null) {
      const gapLines = Math.round((y - prevY) / 10 / LINE_PT) - 1;
      for (let i = 0; i < gapLines; i++) out.push('');
    }
    row.sort((a, b) => a.col - b.col || a.x - b.x);
    let s = '';
    if (row.some((c) => c.w)) {
      // Proportional line: flow left to right, one space per gap of about a space width.
      row.sort((a, b) => a.x - b.x);
      let end = null;
      for (const c of row) {
        const spaceW = 72 / (c.cpi || 10);
        if (end == null) { while (s.length < c.col - lc) s += ' '; } else {
          const gap = c.x - end;
          if (gap < -0.5 * (c.w || spaceW)) continue; // overstrike
          for (let i = Math.round(gap / spaceW); i > 0; i--) s += ' ';
        }
        s += c.ch;
        end = c.x + (c.w || spaceW);
      }
    } else {
      for (const { col, ch } of row) {
        const target = col - lc;
        while (s.length < target) s += ' ';
        if (s.length === target) s += ch;
      }
    }
    if (reds.length) s = s.replace(/█ +(?=█)/g, (m) => '█'.repeat(m.length));
    out.push(s.replace(/\s+$/, ''));
    prevY = y;
  }
  return out.join('\n');
}

/** Sheets that haven't been trashed, with their display number (1-based). */
/** Letters struck on a sheet (type that pressed into it), blanked ones aside. */
const pressed = (pg) => (pg?.marks || []).filter((m) => (m.k === 's' || m.k === 'l') && m.ch && m.ch.trim());

/**
 * The dents in a sheet: its own letters, pressed in from the front, and (if it was once the backing
 * sheet) the letters typed on every sheet in front of it while it was there.
 */
export function dentsOf(S, i) {
  const pg = S.pages[i];
  return { own: pressed(pg), behind: (pg?.impressed || []).filter((m) => m.ch && m.ch.trim()) };
}

/**
 * What's pressed into the backing sheet behind the paper: every letter typed since it went in, on
 * whatever sheet, in the order typed — burnt, binned or blacked out. (A wiped sheet's are gone.)
 */
export function backingLetters(S) {
  if (S.backingAt == null) return [];
  const since = S.backingAt;
  const out = [];
  for (const pg of S.pages) for (const mk of pg.marks) if (mk.k === 's' && mk.ch && mk.ch.trim() && (mk.t ?? 0) >= since) out.push(mk);
  return out.sort((a, b) => (a.t ?? 0) - (b.t ?? 0) || a.i - b.i);
}

/**
 * Every letter on the ribbon in the machine now, in the order it was struck (since that ribbon was
 * fitted): whatever became of the paper, blacked out or burnt. Not a correction tab's white strikes.
 */
export function ribbonLetters(S, m = S.m) {
  const since = S.ribbonAt?.[m] ?? -Infinity;
  const out = [];
  for (const pg of S.pages) for (const mk of pg.marks) if (mk.k === 's' && mk.m === m && !mk.ct && mk.ch && mk.ch.trim() && (mk.t ?? 0) >= since) out.push(mk);
  return out.sort((a, b) => (a.t ?? 0) - (b.t ?? 0) || a.i - b.i);
}

export function livePages(state) {
  const out = [];
  state.pages.forEach((pg, i) => { if (!state.discarded?.[i]) out.push({ pg, i, n: out.length + 1 }); });
  return out;
}

export function docText(state) {
  const lm = state.cfg.margins.l * MM;
  return livePages(state).map(({ pg }) => pageText(pg, lm)).join('\n\n\f\n\n').replace(/\n\n\f\n\n$/, '');
}

/**
 * The text of every sheet, for searching: its index, its words, and whether it's still in the
 * document (a thrown-away sheet stays in the bin until it's emptied, and can still be found there).
 */
export function sheetTexts(state) {
  const lm = state.cfg.margins.l * MM;
  return state.pages.map((pg, p) => ({ p, t: pageText(pg, lm), live: !state.discarded?.[p] }));
}

export function countWords(text) {
  const m = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu);
  return m ? m.length : 0;
}

/** Bounding box of a mark in page points (generous: covers jitter, bleed and shadows). */
export function markBBox(mk) {
  if (mk.k === 'd' || mk.k === 'sp' || mk.k === 'rd' || PAPER_KINDS.has(mk.k)) return mk.bb;
  if (mk.k === 'st') {
    const e = mk.s === 'ring' ? mk.r * 1.08 + 10 : mk.s === 'splash' ? mk.r * 1.6 + 70 : mk.s === 'thumb' ? mk.r * 1.15 + 4
      : mk.s === 'blot' ? mk.r * 2.6 + 6 : mk.r * 3 + 6;
    return { x: mk.x - e, y: mk.y - e, w: e * 2, h: e * 2 };
  }
  if (mk.k === 'f' || mk.k === 'er') return { x: mk.x0 - 2.5, y: mk.y - 12.5, w: mk.x1 - mk.x0 + 5, h: 18 };
  const pitch = markW(mk);
  const fs = fontSizeFor(mk.m || DEFAULT_MACHINE, mk.cpi || 10);
  const pad = 3 + (mk.smear ? 3 : 0) + Math.abs(mk.ox || 0) + Math.abs(mk.oy || 0) + (mk.hs ? 2 : 0);
  return { x: mk.x - pad, y: mk.y - fs * 1.25 - pad, w: pitch + pad * 2, h: fs * 1.75 + pad * 2 };
}
