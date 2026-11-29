// Page stack: a slim strip on the left edge with thumbnails of all sheets.
// Opened with the Sheets button in the top bar (stays open until closed),
// or for a moment by hovering the left edge.

import { el } from '../util.js';
import { PageSurface } from '../render/page.js';
import { HALF_PT, MM, livePages, pageText, countWords, baselineY } from '../model.js';
import { MOD, keyOf } from './shortcuts.js';

const HAS_KEYBOARD = matchMedia('(hover: hover) and (pointer: fine)').matches;

export class PageStack {
  constructor(app) {
    this.app = app;
    this.el = document.querySelector('#pagestack');
    this.hot = document.querySelector('#stack-hot');
    this.list = el('div', { class: 'stack-list', role: 'list' });
    this.textCache = new Map();
    this.trashOpen = false;
    this.trashLabel = el('span');
    this.trashToggle = el('button', { class: 'trashtoggle', type: 'button', 'aria-expanded': 'false',
      onclick: () => { this.trashOpen = !this.trashOpen; this.update(); } }, this.trashLabel,
      el('span', { class: 'trashchev', 'aria-hidden': 'true', text: '›' }));
    this.trashList = el('div', { class: 'trashlist', role: 'list', hidden: true });
    this.trash = el('div', { class: 'stack-trash', hidden: true }, this.trashToggle, this.trashList);
    // Up and down arrows move between sheets.
    this.list.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const btns = [...this.list.querySelectorAll('.sheetopen')];
      const at = btns.indexOf(document.activeElement);
      if (at < 0) return;
      e.preventDefault(); e.stopPropagation();
      btns[Math.max(0, Math.min(btns.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
    });
    // Opened for a look (hover): a pin keeps it open. Kept open: × closes it.
    this.closeBtn = el('button', { class: 'stack-close', type: 'button', onclick: () => this.togglePinned(!this.pinned) });
    this.setHeadButton();
    this.el.append(el('div', { class: 'stack-title' }, el('h2', { text: 'Sheets' }), this.closeBtn), this.list, this.trash);
    this.cache = new Map();
    this.visible = false;
    this.pinned = false;
    // Only a real pointer can hover: on a touch screen a tap sends a mouseenter too, and the
    // sheets would pop open under your finger.
    this.hot.addEventListener('mouseenter', () => { if (matchMedia('(hover: hover)').matches) this.show(true); });
    // The pull tab on the left edge: shows the sheets are there. Hover for a look, click to keep them open.
    this.tab = document.querySelector('#stack-tab');
    this.tabCount = this.tab.querySelector('.st-count');
    this.tab.addEventListener('mouseenter', () => { if (matchMedia('(hover: hover)').matches) this.show(true); });
    this.tab.addEventListener('click', () => { this.togglePinned(true); app.input.focus(); });
    // Opened by pointing at it: it closes once the pointer has clearly moved away (even in one quick jump).
    document.addEventListener('pointermove', (e) => {
      if (!this.visible || this.pinned || !this.el.dataset.hover || e.pointerType !== 'mouse') return;
      // Its open width, not its on-screen box: while it's still sliding in, that box is off to the left.
      if (e.clientX > this.el.offsetLeft + this.el.offsetWidth + 30) this.hide();
    });
    this.el.addEventListener('mouseleave', () => { if (!this.pinned) this.hide(); });
    this.browse = document.querySelector('#browse');
    this.buildBrowse();
  }

  /** auto: opened by the app (the flash after a new sheet), not by you. */
  show(hover, auto = false) {
    if (this.app.replay?.open) return;
    this.visible = true;
    this.el.classList.add('show');
    document.body.classList.add('stack-open');
    this.tab.classList.remove('nudge');
    if (!auto && !this.app.prefs.stackSeen) { this.app.prefs.stackSeen = true; this.app.savePrefs(); this.app.ui.clearHint('stacktab'); }
    this.scrollCurrent = true;
    this.el.setAttribute('aria-hidden', 'false');
    this.update();
    if (hover) this.el.dataset.hover = '1';
  }

  /** The Sheets button: keep the strip open until it's pressed again or closed. */
  setHeadButton() {
    const b = this.closeBtn;
    if (this.pinned) {
      b.textContent = '×';
      b.setAttribute('aria-label', 'Close sheets'); b.title = 'Close';
    } else {
      b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.6 2.2 13.8 6.4 12.4 7 10.3 9.1 10.6 12 9.4 13.2 6.9 10.7 3.6 14 2 14 2 12.4 5.3 9.1 2.8 6.6 4 5.4 6.9 5.7 9 3.6Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';
      b.setAttribute('aria-label', 'Keep the sheets open'); b.title = 'Keep open';
    }
  }

  togglePinned(on = !this.pinned) {
    this.pinned = on;
    this.setHeadButton();
    if (on) this.show(); else this.hide();
    this.app.topbar?.refresh();
  }

  hide() {
    this.visible = false;
    this.el.classList.remove('show');
    document.body.classList.remove('stack-open');
    this.el.setAttribute('aria-hidden', 'true');
    delete this.el.dataset.hover;
  }

  /** The tab's count of sheets. */
  updateTab(n) {
    this.tabCount.textContent = String(n);
    this.tab.setAttribute('aria-label', `Show sheets (${n})`);
    this.tab.title = `Sheets: ${keyOf('sheetPrev')} looks through them`;
  }

  /** Until you've opened the strip yourself, the tab nudges after a new sheet to show where the earlier ones went. */
  nudge() {
    if (this.app.prefs.stackSeen || this.visible || this.app.replay?.open) return;
    this.tab.classList.remove('nudge');
    if (!this.app.reducedMotion) { void this.tab.offsetWidth; this.tab.classList.add('nudge'); }
    const hover = matchMedia('(hover: hover)').matches;
    this.app.ui.hint(hover ? 'Your earlier sheets are on the left: point at the tab to see them' : 'Your earlier sheets are on the left: tap the tab to see them', 'stacktab', 4500);
  }

  /** Soon, not on every keystroke: keeps the live sheet's thumbnail and carriage line current while the strip is open. */
  scheduleUpdate() {
    if (!this.visible) return;
    clearTimeout(this.updTimer);
    this.updTimer = setTimeout(() => this.update(), 500);
  }

  /** What's on a sheet: its first typed line and how many words, cached until the sheet changes. */
  summary(pg, i) {
    const S = this.app.state;
    const sig = `${pg.marks.length}|${S.cfg.margins.l}`;
    let c = this.textCache.get(i);
    if (c && c.sig === sig) return c;
    const text = pageText(pg, S.cfg.margins.l * MM);
    const line = (text.split('\n').find((l) => l.trim()) || '').trim();
    c = { sig, line: line.length > 64 ? `${line.slice(0, 62).trimEnd()}…` : line, words: countWords(text) };
    this.textCache.set(i, c);
    return c;
  }

  thumb(pg, i, w) {
    const app = this.app;
    const key = `${i}`;
    let entry = this.cache.get(key);
    if (!entry) {
      entry = { canvas: el('canvas', { class: 'thumb', width: '1', height: '1', 'aria-hidden': 'true' }), sig: '' };
      this.cache.set(key, entry);
    }
    const sig = `${pg.marks.length}|${pg.paper}|${app.ink.generation}|${w}`;
    if (entry.sig !== sig) {
      entry.sig = sig;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      entry.canvas.style.width = `${w}px`;
      entry.canvas.style.height = `${Math.round((w * pg.h) / pg.w)}px`;
      PageSurface.renderFull(app.ink, pg, (w / pg.w) * dpr, {}).then((c) => {
        entry.canvas.width = c.width; entry.canvas.height = c.height;
        entry.canvas.getContext('2d').drawImage(c, 0, 0);
      });
    }
    return entry.canvas;
  }

  async update() {
    if (!this.visible) return;
    const app = this.app;
    const replay = !!app.replay?.open;
    const S = replay ? app.replay.liveDeriv.state : app.state;
    const live = livePages(S);
    const carbon = !!app.doc.settings.carbon;
    const narrow = matchMedia('(max-width: 560px), (hover: none)').matches;
    const W = narrow ? 56 : 50;
    const rows = live.map(({ pg, i, n }) => {
      const current = i === S.page;
      const viewing = i === app.viewPage && !app.viewCarbon;
      const sum = this.summary(pg, i);
      const canvas = this.thumb(pg, i, W);
      const thumb = el('span', { class: 'sheetthumb' + (carbon ? ' has-carbon' : '') }, canvas);
      if (current) {
        // Where the carriage is on the sheet in the machine.
        const line = el('span', { class: 'carline', 'aria-hidden': 'true' });
        line.style.top = `${Math.max(0, Math.min(100, (baselineY(S) / pg.h) * 100)).toFixed(2)}%`;
        thumb.append(line);
      }
      const status = current ? 'In the machine' : sum.words ? `${sum.words} ${sum.words === 1 ? 'word' : 'words'}` : '';
      const open = el('button', {
        class: 'sheetopen', type: 'button',
        'aria-label': `Sheet ${n}${current ? ', in the machine' : ''}${sum.line ? `: ${sum.line}` : ', blank'}`,
        'aria-current': viewing ? 'true' : null,
        onclick: () => app.browseSheet(i, false),
      }, thumb, el('span', { class: 'sheettext' },
        el('span', { class: 'sheetname', text: `Sheet ${n}` }),
        sum.line ? el('span', { class: 'sheetline', text: sum.line }) : el('span', { class: 'sheetline empty', text: 'Nothing typed yet' }),
        status ? el('span', { class: 'sheetmeta' + (current ? ' live' : ''), text: status }) : null));
      const acts = [];
      if (carbon) {
        acts.push(el('button', {
          class: 'sheetcarbon' + (i === app.viewPage && app.viewCarbon ? ' on' : ''), type: 'button',
          'aria-label': `Look at the carbon copy of sheet ${n}`, title: 'Carbon copy', onclick: () => app.browseSheet(i, true),
        }, 'Carbon'));
      }
      if (!replay) {
        acts.push(el('button', {
          class: 'sheetx', type: 'button', title: 'Throw away',
          'aria-label': `Throw sheet ${n} away${current ? ' (a fresh sheet goes in)' : ''}`,
          onclick: (e) => { e.stopPropagation(); app.trashSheet(i); },
        }, el('span', { 'aria-hidden': 'true', text: '×' })));
      }
      return el('div', { class: 'sheetrow' + (current ? ' current' : '') + (viewing ? ' viewing' : ''), role: 'listitem' }, open, ...acts);
    });
    if (!replay) {
      rows.push(el('div', { class: 'sheetrow newrow', role: 'listitem' }, el('button', {
        class: 'sheetopen sheetnew', type: 'button', onclick: () => { app.shortcut('newSheet'); app.input.focus(); },
      }, el('span', { class: 'newthumb', 'aria-hidden': 'true' }, el('span', { text: '+' })),
      el('span', { class: 'sheettext' }, el('span', { class: 'sheetname', text: 'Feed a new sheet' }),
        HAS_KEYBOARD ? el('span', { class: 'sheetmeta', text: `${MOD}+↵` }) : null))));
    }
    this.list.replaceChildren(...rows);
    this.renderTrash(S, replay);
    if (this.scrollCurrent) {
      this.scrollCurrent = false;
      requestAnimationFrame(() => this.list.querySelector('.sheetrow.current')?.scrollIntoView({ block: 'nearest' }));
    }
  }

  /** The thrown-away pile: shut, with a count; open, each sheet can be brought back. */
  renderTrash(S, replay) {
    const gone = this.app.archive ? this.app.archive.binnedPages().map((i) => ({ pg: S.pages[i], i })) : [];
    this.trash.hidden = replay || !gone.length;
    if (this.trash.hidden) return;
    this.trashToggle.setAttribute('aria-expanded', String(this.trashOpen));
    this.trashLabel.textContent = `In the bin (${gone.length})`;
    this.trashList.hidden = !this.trashOpen;
    if (!this.trashOpen) return;
    this.trashList.replaceChildren(...gone.map(({ pg, i }) => {
      const sum = this.summary(pg, i);
      return el('div', { class: 'trashrow', role: 'listitem' },
        el('span', { class: 'sheetthumb small' }, this.thumb(pg, i, 34)),
        el('span', { class: 'sheetline', text: sum.line || 'Nothing typed' }),
        el('button', { class: 'trashback', type: 'button', 'aria-label': `Bring back the sheet that starts “${sum.line}”`, onclick: () => this.app.restoreSheet(i) }, 'Fish it out'));
    }));
  }

  buildBrowse() {
    const app = this.app;
    this.browseLabel = el('span', { class: 'blabel' });
    this.lineInput = el('input', { type: 'number', min: '1', max: '99', step: '1', 'aria-label': 'Line to carry on typing from', class: 'lineinput' });
    this.reinsertBtn = el('button', { class: 'btn small primary', type: 'button', onclick: () => this.reinsert() }, 'Put back in');
    this.browse.append(this.browseLabel,
      el('label', { class: 'bline' }, el('span', { text: 'Continue at line' }), this.lineInput),
      this.reinsertBtn,
      el('button', { class: 'btn small', type: 'button', onclick: () => { app.ensureCarriageView(); app.input.focus(); } }, 'Back to carriage'));
  }

  updateBrowse() {
    const app = this.app;
    const S = app.state;
    const browsing = !app.replay?.open && (app.viewPage !== S.page || app.viewCarbon);
    this.browse.hidden = !browsing;
    if (!browsing) return;
    const pg = S.pages[app.viewPage];
    const live = livePages(S);
    const n = live.find((p) => p.i === app.viewPage)?.n ?? app.viewPage + 1;
    this.browseLabel.textContent = app.viewCarbon ? `Carbon copy of sheet ${n}` : `Sheet ${n} of ${live.length}`;
    const canReinsert = !app.viewCarbon;
    this.reinsertBtn.hidden = !canReinsert;
    this.lineInput.parentElement.hidden = !canReinsert;
    if (canReinsert && document.activeElement !== this.lineInput) {
      // Default: the line after the last one typed on that sheet, where you'd carry on.
      let last = -Infinity;
      for (const m of pg.marks) if (m.k === 's' && m.y > last) last = m.y;
      const line = last === -Infinity ? 1 : Math.round((last - pg.y0) / HALF_PT / 2) + 2;
      this.lineInput.value = String(Math.max(1, Math.min(99, line)));
    }
  }

  reinsert() {
    const app = this.app;
    const line = Math.max(1, Math.min(99, Number(this.lineInput.value) || 1));
    app.reinsertSheet(app.viewPage, (line - 1) * 2);
  }
}
