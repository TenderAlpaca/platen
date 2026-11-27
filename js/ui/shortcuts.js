// One list of keyboard shortcuts, shared by the shortcut card and the menu,
// so both always say the same thing in the same words.

export const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
export const MOD = IS_MAC ? '⌘' : 'Ctrl';
export const ALT = IS_MAC ? '⌥' : 'Alt';

/** [group, rows]; a row is [keys, what it does, id?]. Rows with an id are machine-specific or preset-specific. */
export const SHORTCUT_GROUPS = [
  ['Typing', [
    [['⇧', '⌫'], 'Correct the last letter'],
    [[MOD, '⇧', '⌫'], 'White out the last word'],
    [[MOD, 'Z'], 'Undo', 'undo'],
    [[MOD, 'V'], 'Paste text and watch it typed out (Esc stops)'],
    [['↑', '↓'], 'Roll the paper half a line (⇧ for a whole line)'],
    [['←', '→'], 'Move the carriage one space'],
    [[ALT, 'click'], 'Move the carriage to that spot'],
    [['Ctrl', '.'], 'Type past the margin'],
  ]],
  ['Paper', [
    [[MOD, '↵'], 'Feed a new sheet'],
    [[ALT, 'X'], 'Throw this sheet away'],
    [[MOD, '+', '−'], `Zoom in or out (${MOD} + scroll works too)`],
    [[MOD, '0'], 'Fit the page on screen'],
  ]],
  ['Machine', [
    [[ALT, '1–0'], 'Pick one of the first ten machines'],
    [[ALT, '[', ']'], 'Previous or next machine'],
    [[ALT, 'R'], 'Switch to the red half of the ribbon and back'],
    [[ALT, 'I'], 'Swap to the italic shuttle', 'shuttle'],
    [[ALT, 'L'], 'Line memory on or off', 'lcd'],
  ]],
  ['Platen', [
    [['Esc'], 'Open or close the menu (also frees a jam)'],
    [[ALT, 'P'], 'Replay your typing'],
    [[ALT, 'K'], 'Show or hide the shortcut card'],
  ]],
];
