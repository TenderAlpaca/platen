// Every keyboard shortcut, in one table. The same table drives the key handling,
// the shortcut card, the menu's Keys page and the hints in button tooltips, so they
// can't drift apart.
//
// The idea, in one line: plain keys type; Ctrl (⌘ on a Mac) does what it does in any
// app; Alt (⌥) works the machine and the things on the desk, mostly by first letter.

export const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
export const MOD = IS_MAC ? '⌘' : 'Ctrl';
export const ALT = IS_MAC ? '⌥' : 'Alt';
export const SHIFT = IS_MAC ? '⇧' : 'Shift';
export const CTRL = IS_MAC ? '⌃' : 'Ctrl';

/** The one sentence that explains the scheme. */
export const SCHEME = `Plain keys type. ${MOD} does what it does in any app; ${ALT} works the machine and the desk, mostly by first letter.`;

// A binding: which modifier ('mod' = Ctrl or ⌘, 'ctrl' = Ctrl everywhere, 'alt' = Alt or ⌥, none = no modifier),
// whether Shift must be down (true), up (false) or either (undefined), and the key by its code.
const b = (mods, code, shift = false) => ({ mods, code, shift });
const digits = Array.from({ length: 10 }, (_, i) => b('alt', `Digit${i}`));

/**
 * Groups follow the screen: the keyboard, the page, the machine (top bar), the tool rail (right),
 * your documents, and Platen itself. Each row: id, keys as shown, what it does, the bindings that
 * trigger it (none for keys the typewriter handles itself), and when the row applies.
 */
export const KEYMAP = [
  ['Typing', [
    { id: 'correct', keys: [SHIFT, '⌫'], label: 'White out the last letter' },
    { id: 'correctWord', keys: [MOD, '⌫'], label: 'White out the last word', bind: [b('mod', 'Backspace', undefined)] },
    { id: 'tab', keys: ['Tab'], label: 'Jump to the next tab stop' },
    { id: 'carriage', keys: ['←', '→'], pair: true, label: 'Move the carriage one space' },
    { id: 'platen', keys: ['↑', '↓'], pair: true, label: `Roll the paper half a line (${SHIFT} for a whole one)` },
    { id: 'click', keys: [ALT, 'click'], label: 'Move the carriage to that spot' },
    { id: 'marginRelease', keys: [ALT, '.'], label: 'Margin release: type past the margin', bind: [b('alt', 'Period'), b('ctrl', 'Period', undefined)] },
    { id: 'undo', keys: [MOD, 'Z'], label: 'Undo', bind: [b('mod', 'KeyZ')], when: 'undo' },
    { id: 'paste', keys: [MOD, 'V'], label: 'Paste text and watch it typed out (Esc stops)' },
  ]],
  ['The page', [
    { id: 'newSheet', keys: [MOD, '↵'], label: 'Feed a new sheet', bind: [b('mod', 'Enter', undefined), b('mod', 'NumpadEnter', undefined)] },
    { id: 'sheetPrev', keys: [ALT, '↑', '↓'], pair: true, label: 'Look at the sheet before or after', bind: [b('alt', 'ArrowUp')] },
    { id: 'sheetNext', bind: [b('alt', 'ArrowDown')] },
    { id: 'trash', keys: [ALT, '⌫'], label: 'Throw this sheet away', bind: [b('alt', 'Backspace'), b('alt', 'Delete')] },
    { id: 'zoomIn', keys: [MOD, '+', '−'], pair: true, label: `Zoom in or out (or ${MOD} + scroll)`, bind: [b('mod', 'Equal', undefined), b('mod', 'NumpadAdd', undefined)] },
    { id: 'zoomOut', bind: [b('mod', 'Minus', undefined), b('mod', 'NumpadSubtract', undefined)] },
    { id: 'fit', keys: [MOD, '0'], label: 'The whole page', bind: [b('mod', 'Digit0'), b('mod', 'Numpad0')] },
  ]],
  ['The machine', [
    { id: 'machinePrev', keys: [ALT, '[', ']'], pair: true, label: 'Previous or next machine', bind: [b('alt', 'BracketLeft')] },
    { id: 'machineNext', bind: [b('alt', 'BracketRight')] },
    { id: 'machineN', keys: [ALT, '1–0'], label: 'One of the first ten machines', bind: digits },
    { id: 'ribbon', keys: [ALT, 'R'], label: 'Red half of the ribbon, and back', bind: [b('alt', 'KeyR')] },
    { id: 'shuttle', keys: [ALT, 'I'], label: 'Italic type shuttle, and back', bind: [b('alt', 'KeyI')], when: 'shuttle' },
    { id: 'lcd', keys: [ALT, SHIFT, 'L'], label: 'Line memory on or off', bind: [b('alt', 'KeyL', true)], when: 'lcd' },
    { id: 'mute', keys: [ALT, 'M'], label: 'Sound off or on', bind: [b('alt', 'KeyM')], global: true },
  ]],
  ['On the desk', [
    { id: 'tool:pencil', keys: [ALT, 'P'], label: 'Pencil', bind: [b('alt', 'KeyP')] },
    { id: 'tool:pencilside', keys: [ALT, SHIFT, 'P'], label: 'Pencil on its side: shading, and rubbings of what’s pressed into the paper', bind: [b('alt', 'KeyP', true)] },
    { id: 'tool:pen', keys: [ALT, 'F'], label: 'Fountain pen', bind: [b('alt', 'KeyF')] },
    { id: 'tool:fluid', keys: [ALT, 'W'], label: 'Correction fluid (white-out)', bind: [b('alt', 'KeyW')] },
    { id: 'tool:ctab', keys: [ALT, 'T'], label: 'Correction tab in or out', bind: [b('alt', 'KeyT')] },
    { id: 'tool:eraser', keys: [ALT, 'E'], label: 'Typewriter eraser', bind: [b('alt', 'KeyE')] },
    { id: 'tool:marker', keys: [ALT, 'X'], label: 'Black marker: X it out', bind: [b('alt', 'KeyX')] },
    { id: 'tool:tape', keys: [ALT, SHIFT, 'X'], label: 'Redaction tape', bind: [b('alt', 'KeyX', true)] },
    { id: 'tool:stamp', keys: [ALT, 'S'], label: 'Stamps', bind: [b('alt', 'KeyS')] },
    { id: 'tool:loupe', keys: [ALT, 'L'], label: 'Loupe', bind: [b('alt', 'KeyL')] },
    { id: 'tool:gauge', keys: [ALT, 'G'], label: 'Line gauge', bind: [b('alt', 'KeyG')] },
    { id: 'tool:speedo', keys: [ALT, 'O'], label: 'Speed gauge, on the desk or off', bind: [b('alt', 'KeyO')] },
    { id: 'tool:brush', keys: [ALT, 'B'], label: 'Type brush', bind: [b('alt', 'KeyB')] },
    { id: 'tool:mug', keys: [ALT, 'C'], label: 'Coffee', bind: [b('alt', 'KeyC')] },
    { id: 'tool:iron', keys: [ALT, 'J'], label: 'Iron, for crumpled or folded sheets', bind: [b('alt', 'KeyJ')] },
    { id: 'tool:lighter', keys: [ALT, SHIFT, 'B'], label: 'Lighter: burn a sheet', bind: [b('alt', 'KeyB', true)] },
    { id: 'tool:window', keys: [ALT, 'U'], label: 'Hold the sheet (or the backing sheet, or the ribbon) up to the light', bind: [b('alt', 'KeyU')] },
    { id: 'tool:ditto', keys: [ALT, 'D'], label: 'Ditto copies', bind: [b('alt', 'KeyD')] },
    { id: 'tool:lessons', keys: [ALT, 'A'], label: 'Typing assignments', bind: [b('alt', 'KeyA')] },
    { id: 'tool:envelope', keys: [ALT, 'V'], label: 'Put it in an envelope', bind: [b('alt', 'KeyV')] },
  ]],
  ['Documents', [
    { id: 'save', keys: [MOD, 'S'], label: 'Save now (it also saves by itself)', bind: [b('mod', 'KeyS')], global: true },
    { id: 'open', keys: [MOD, 'O'], label: 'Your files: desk, cabinet, shelf, letter tray, bin', bind: [b('mod', 'KeyO')], global: true },
    { id: 'find', keys: [MOD, 'F'], label: 'Search your files', bind: [b('mod', 'KeyF')], global: true },
    { id: 'newDoc', keys: [ALT, 'N'], label: 'New document', bind: [b('alt', 'KeyN')] },
    { id: 'pdf', keys: [MOD, 'P'], label: 'Save as PDF', bind: [b('mod', 'KeyP')], global: true },
    { id: 'replay', keys: [ALT, 'H'], label: 'Replay the history of your typing', bind: [b('alt', 'KeyH')], global: true },
  ]],
  ['Platen', [
    { id: 'escape', keys: ['Esc'], label: 'Put down what’s in your hand, close what’s open, or open the menu' },
    { id: 'keys', keys: [MOD, '/'], label: 'This card, on or off', bind: [b('mod', 'Slash', undefined), b('alt', 'KeyK')], global: true },
  ]],
];

const ALL = KEYMAP.flatMap(([, rows]) => rows);
const BY_ID = new Map(ALL.map((r) => [r.id, r]));

function modsMatch(e, mods) {
  const mod = IS_MAC ? e.metaKey : e.ctrlKey;
  switch (mods) {
    case 'mod': return mod && !e.altKey && (IS_MAC ? !e.ctrlKey : !e.metaKey);
    case 'ctrl': return e.ctrlKey && !e.altKey && !e.metaKey;
    case 'alt': return e.altKey && !e.ctrlKey && !e.metaKey; // AltGr (Ctrl+Alt) still types its characters
    default: return !e.altKey && !e.ctrlKey && !e.metaKey;
  }
}

/** The row a key press triggers, with the digit for machine numbers; null if it's not a shortcut. */
export function matchShortcut(e) {
  for (const row of ALL) {
    for (const bd of row.bind || []) {
      if (e.code !== bd.code || !modsMatch(e, bd.mods)) continue;
      if (bd.shift !== undefined && bd.shift !== e.shiftKey) continue;
      const arg = row.id === 'machineN' ? (Number(e.code.slice(5)) + 9) % 10 : undefined;
      return { row, arg };
    }
  }
  return null;
}

/** Keys as written in a sentence: "Alt+P", "⌥P" on a Mac; a pair like [ ] becomes "Alt+[ or ]". */
export function keyText(keys, pair) {
  const j = (ks) => (IS_MAC ? ks.join('') : ks.join('+'));
  return pair ? `${j(keys.slice(0, -1))} or ${keys[keys.length - 1]}` : j(keys);
}

/** The keys for an action as written in a sentence ("Alt+H"), or '' if it has none. */
export function keyOf(id) {
  const row = BY_ID.get(id);
  return row && row.keys ? keyText(row.keys, row.pair) : '';
}

/** The keys for an action as a tooltip suffix: " (Alt+P)". Empty if it has none. */
export function keyHint(id) {
  const row = BY_ID.get(id);
  return row && row.keys ? ` (${keyText(row.keys, row.pair)})` : '';
}
