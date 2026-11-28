// Machine profiles, paper definitions, realism presets and keyboard geometry.
// Machines are data: adding a seventh means adding one object to MACHINES.

/** @typedef {import('./types.js').MachineProfile} MachineProfile */

const ASCII = (() => {
  let s = '';
  for (let c = 32; c < 127; c++) s += String.fromCharCode(c);
  return s;
})();

export const SAMPLE_TEXT = ['The quick brown fox jumps', 'over the lazy dog.', '1 2 3 4 5 6 7 8 9 10'];

/** @type {MachineProfile[]} */
export const MACHINES = [
  {
    id: 'underwood', group: 'classic', name: 'Underwood No. 5', era: '1920s desk · typebar',
    blurb: 'Heavy, loud, deep and messy. Chipped e, filled o, no 1 or ! key. Jams if you rush it.',
    kind: 'typebar', pitchCpi: 10,
    font: { family: 'Special Elite', weight: 400, sizePt: 12, fallbacks: ['Courier Prime', 'Cutive Mono'], xScale: 1, spreadPt: 0.05 },
    charset: {
      mode: 'custom', native: '',
      missing: ['1', '!', '[', ']', '{', '}', '<', '>', '|', '\\', '~', '^', '`', '=', '+', '_'],
      hints: {
        '1': 'No 1 on this machine — use lowercase l',
        '!': "No ! key — type ' then Backspace then . for !",
        '=': 'No = key — type - then Backspace, roll the platen half a line up (↑), and type - again',
        '+': 'No + key — type - then Backspace then : for a rough +',
        '_': 'No underscore — Backspace over the word and type hyphens on a half-line down (↓)',
      },
    },
    jitter: { baselinePt: 0.42, rotationDeg: 0.85, xPt: 0.28, capsBaselineOffsetPt: 0.22 },
    ink: { baseDensity: 0.93, variance: 0.17, pressureSensitivity: 0.45, unevenMask: 'top', bleedPx: 0.5,
      ribbonWearRate: 0.00013, ribbonFloor: 0.45, film: false, colors: ['black', 'red'] },
    defects: {
      e: { baselinePt: 0.4, chips: [{ x: 0.78, y: -0.35, r: 0.55 }, { x: 0.3, y: -0.62, r: 0.35 }] },
      o: { fillCounter: 0.6 },
      t: { rotationDeg: -0.6 },
      a: { faint: 'right' },
      s: { chips: [{ x: 0.5, y: -0.2, r: 0.32 }] },
    },
    mechanics: { slackPt: [0.9, 0.4], hammerRiseMs: 66, hammerReturnMs: 86, returnMs: 440, bellColsBeforeMargin: 8,
      jamWindowMs: 58, keyRepeat: false, fanSlots: 44 },
    correction: 'fluid',
    sound: {
      master: 0.95,
      thock: { cutoff: 2200, bodyHz: 170, decay: 0.07 },
      strike: { partials: [1580, 2350, 3420], decay: 0.075, knockHz: 108, brightness: 0.55 },
      space: { bodyHz: 140 },
      bell: { baseHz: 1480, ratios: [1, 2.76, 5.4, 8.93], decay: 1.9 },
      ret: { ticks: 28, slideCutoff: 800, stopHz: 82 },
    },
    theme: { desk: 'walnut', lampWarmth: 0.85 },
  },
  {
    id: 'olivetti', group: 'classic', name: 'Olivetti Lettera 32', era: '1960s portable · typebar',
    blurb: 'Light, crisp, a bright clack. Low jitter, ink a touch faint on the left, a small bell.',
    kind: 'typebar', pitchCpi: 10,
    font: { family: 'Courier Prime', weight: 400, sizePt: 12, fallbacks: ['Cutive Mono', 'IBM Plex Mono'], xScale: 1, spreadPt: 0.2 },
    charset: { mode: 'full', native: 'àèéìòùÀÈÉÌÒÙ', missing: [], hints: {} },
    jitter: { baselinePt: 0.16, rotationDeg: 0.32, xPt: 0.12, capsBaselineOffsetPt: 0.04 },
    ink: { baseDensity: 0.88, variance: 0.1, pressureSensitivity: 0.32, unevenMask: 'left', bleedPx: 0.36,
      ribbonWearRate: 0.00011, ribbonFloor: 0.45, film: false, colors: ['black', 'red'] },
    defects: { r: { faint: 'top' } },
    mechanics: { slackPt: [0.8, 0.35], hammerRiseMs: 48, hammerReturnMs: 66, returnMs: 300, bellColsBeforeMargin: 8,
      jamWindowMs: 40, keyRepeat: false, fanSlots: 44 },
    correction: 'fluid',
    sound: {
      master: 0.85,
      thock: { cutoff: 3600, bodyHz: 320, decay: 0.04 },
      strike: { partials: [2050, 3150, 3980], decay: 0.045, knockHz: 135, brightness: 0.9 },
      space: { bodyHz: 230 },
      bell: { baseHz: 2380, ratios: [1, 2.76, 5.4, 8.93], decay: 1.2 },
      ret: { ticks: 18, slideCutoff: 1300, stopHz: 120 },
    },
    theme: { desk: 'linen', lampWarmth: 0.6 },
  },
  {
    id: 'hermes', group: 'classic', name: 'Hermes 3000', era: '1960s premium portable · typebar',
    blurb: 'Smooth and refined, a soft thock. Very low jitter, even ink, a quiet return.',
    kind: 'typebar', pitchCpi: 12,
    font: { family: 'Cutive Mono', weight: 400, sizePt: 10, fallbacks: ['Courier Prime', 'IBM Plex Mono'], xScale: 1, spreadPt: 0.24 },
    charset: { mode: 'full', native: 'äöüÄÖÜéèàç', missing: [], hints: {} },
    jitter: { baselinePt: 0.09, rotationDeg: 0.18, xPt: 0.07, capsBaselineOffsetPt: 0 },
    ink: { baseDensity: 0.9, variance: 0.06, pressureSensitivity: 0.25, unevenMask: 'none', bleedPx: 0.3,
      ribbonWearRate: 0.0001, ribbonFloor: 0.47, film: false, colors: ['black', 'red'] },
    defects: {},
    mechanics: { slackPt: [0.55, 0.25], hammerRiseMs: 52, hammerReturnMs: 72, returnMs: 340, bellColsBeforeMargin: 8,
      jamWindowMs: 36, keyRepeat: false, fanSlots: 44 },
    correction: 'fluid',
    sound: {
      master: 0.8,
      thock: { cutoff: 2600, bodyHz: 230, decay: 0.06 },
      strike: { partials: [1720, 2480, 3300], decay: 0.05, knockHz: 118, brightness: 0.5 },
      space: { bodyHz: 190 },
      bell: { baseHz: 1950, ratios: [1, 2.76, 5.4, 8.93], decay: 1.5 },
      ret: { ticks: 20, slideCutoff: 900, stopHz: 100 },
    },
    theme: { desk: 'oak', lampWarmth: 0.7 },
  },
  {
    id: 'selectric', group: 'classic', name: 'IBM Selectric II', era: '1970s electric · type ball',
    blurb: 'Uniform and precise, with a motor hum. Film ribbon, lift-off correction, key repeat, no jams.',
    kind: 'element', pitchCpi: 10, switchablePitch: [10, 12],
    font: { family: 'IBM Plex Mono', weight: 400, sizePt: 12, fallbacks: ['Courier Prime', 'Cutive Mono'], xScale: 1, spreadPt: 0.1 },
    charset: { mode: 'full', native: '', missing: [], hints: {} },
    jitter: { baselinePt: 0.04, rotationDeg: 0.07, xPt: 0.03, capsBaselineOffsetPt: 0 },
    ink: { baseDensity: 0.96, variance: 0.03, pressureSensitivity: 0, unevenMask: 'none', bleedPx: 0.2,
      ribbonWearRate: 0.00004, ribbonFloor: 0.7, film: true, colors: ['black'] },
    defects: {},
    mechanics: { slackPt: [0.15, 0.07], hammerRiseMs: 36, hammerReturnMs: 60, returnMs: 360, bellColsBeforeMargin: 8,
      jamWindowMs: null, keyRepeat: [' ', 'Backspace', 'x', '.', '-', '_'], fanSlots: 0 },
    correction: 'liftoff',
    sound: {
      master: 0.8,
      thock: { cutoff: 1800, bodyHz: 260, decay: 0.035 },
      strike: { partials: [1250, 1900], decay: 0.03, knockHz: 150, brightness: 0.3 },
      space: { bodyHz: 210 },
      bell: { baseHz: 1700, ratios: [1, 2.76, 5.4], decay: 0.9 },
      ret: { ticks: 0, slideCutoff: 600, stopHz: 110 },
      hum: { hz: 60, gain: 0.05 },
    },
    theme: { desk: 'laminate', lampWarmth: 0.35 },
  },
  {
    id: 'brother', group: 'classic', name: 'Brother Deluxe', era: '1970s plastic portable · typebar',
    blurb: 'Rattly, tinny and cheap. Wobbly baseline, capitals sit high, uneven density, jams.',
    kind: 'typebar', pitchCpi: 10,
    font: { family: 'Special Elite', weight: 400, sizePt: 12, fallbacks: ['Courier Prime', 'Cutive Mono'], xScale: 0.96, spreadPt: 0.03 },
    charset: { mode: 'full', native: '', missing: [], hints: {} },
    jitter: { baselinePt: 0.62, rotationDeg: 1.1, xPt: 0.34, capsBaselineOffsetPt: -0.55 },
    ink: { baseDensity: 0.86, variance: 0.27, pressureSensitivity: 0.5, unevenMask: 'bottom', bleedPx: 0.45,
      ribbonWearRate: 0.00014, ribbonFloor: 0.45, film: false, colors: ['black', 'red'] },
    defects: {
      g: { fillCounter: 0.45 },
      d: { chips: [{ x: 0.66, y: -0.8, r: 0.4 }] },
      r: { faint: 'top', baselinePt: -0.25 },
      m: { rotationDeg: 0.7 },
    },
    mechanics: { slackPt: [1.1, 0.5], hammerRiseMs: 56, hammerReturnMs: 78, returnMs: 380, bellColsBeforeMargin: 8,
      jamWindowMs: 52, keyRepeat: false, fanSlots: 44 },
    correction: 'fluid',
    sound: {
      master: 0.85,
      thock: { cutoff: 4200, bodyHz: 380, decay: 0.03 },
      strike: { partials: [2650, 3550, 4300], decay: 0.06, knockHz: 160, brightness: 1 },
      space: { bodyHz: 300 },
      bell: { baseHz: 2900, ratios: [1, 2.76, 5.4, 8.93], decay: 1.05 },
      ret: { ticks: 22, slideCutoff: 1700, stopHz: 145 },
    },
    theme: { desk: 'linen', lampWarmth: 0.55 },
  },
  {
    id: 'olympia', group: 'classic', name: 'Olympia SM9 (Hungarian)', era: '1960s portable · typebar',
    blurb: 'Solid and mid-weight, with a Hungarian keyboard: á é í ó ö ő ú ü ű print natively.',
    kind: 'typebar', pitchCpi: 12,
    font: { family: 'Courier Prime', weight: 400, sizePt: 10, fallbacks: ['IBM Plex Mono', 'Cutive Mono'], xScale: 1, spreadPt: 0.2 },
    charset: { mode: 'full', native: 'áéíóöőúüűÁÉÍÓÖŐÚÜŰ', missing: [], hints: {} },
    jitter: { baselinePt: 0.2, rotationDeg: 0.36, xPt: 0.14, capsBaselineOffsetPt: 0.08 },
    ink: { baseDensity: 0.9, variance: 0.11, pressureSensitivity: 0.38, unevenMask: 'none', bleedPx: 0.38,
      ribbonWearRate: 0.00012, ribbonFloor: 0.45, film: false, colors: ['black', 'red'] },
    defects: { a: { fillCounter: 0.35 } },
    mechanics: { slackPt: [0.65, 0.3], hammerRiseMs: 54, hammerReturnMs: 76, returnMs: 370, bellColsBeforeMargin: 8,
      jamWindowMs: 45, keyRepeat: false, fanSlots: 44 },
    correction: 'fluid',
    sound: {
      master: 0.9,
      thock: { cutoff: 2900, bodyHz: 240, decay: 0.05 },
      strike: { partials: [1850, 2700, 3650], decay: 0.06, knockHz: 122, brightness: 0.7 },
      space: { bodyHz: 200 },
      bell: { baseHz: 2100, ratios: [1, 2.76, 5.4, 8.93], decay: 1.55 },
      ret: { ticks: 24, slideCutoff: 1000, stopHz: 98 },
    },
    theme: { desk: 'walnut', lampWarmth: 0.75 },
  },

  // ── Top of the line ────────────────────────────────────────────────────
  {
    id: 'sg1', group: 'top', name: 'Olympia SG1', era: '1950s–60s office standard · typebar',
    blurb: 'The desk machine collectors call the best ever built. Silky and precise, 11 characters per inch, near-perfect alignment, a deep desk thunk.',
    kind: 'typebar', pitchCpi: 11,
    font: { family: 'Courier Prime', weight: 400, sizePt: 11, fallbacks: ['Cutive Mono', 'IBM Plex Mono'], xScale: 1, spreadPt: 0.16 },
    charset: { mode: 'full', native: 'äöüÄÖÜß', missing: [], hints: {} },
    jitter: { baselinePt: 0.06, rotationDeg: 0.12, xPt: 0.05, capsBaselineOffsetPt: 0 },
    ink: { baseDensity: 0.93, variance: 0.05, pressureSensitivity: 0.22, unevenMask: 'none', bleedPx: 0.32,
      ribbonWearRate: 0.0001, ribbonFloor: 0.47, film: false, colors: ['black', 'red'] },
    defects: {},
    mechanics: { slackPt: [0.45, 0.2], hammerRiseMs: 50, hammerReturnMs: 64, returnMs: 420, bellColsBeforeMargin: 8,
      jamWindowMs: 30, keyRepeat: false, fanSlots: 44 },
    correction: 'fluid',
    sound: {
      master: 0.95, body: 1.35, rattle: 0.7,
      thock: { cutoff: 2400, bodyHz: 200, decay: 0.06 },
      strike: { partials: [1500, 2200, 3100], decay: 0.06, knockHz: 92, brightness: 0.55 },
      space: { bodyHz: 150 },
      bell: { baseHz: 1650, ratios: [1, 2.76, 5.4, 8.93], decay: 2.2 },
      ret: { ticks: 34, slideCutoff: 750, stopHz: 72 },
    },
    theme: { desk: 'oak', lampWarmth: 0.72 },
  },
  {
    id: 'executive', group: 'top', name: 'IBM Executive', era: '1950s–60s electric · proportional spacing',
    blurb: "IBM's executive electric. Proportional spacing: i is narrow, m is wide, so the page reads like print. Carbon film ribbon, power return, no jams.",
    kind: 'typebar', pitchCpi: 32 / 3,
    // Escapement in units of 1/32 inch; the space bar moves 3.
    proportional: {
      upi: 32, space: 3, def: 4,
      units: {
        2: "fijlrt'.,:;!()[]-|`I",
        3: 'acegsvz?"/J*',
        4: 'bdhknopquxyBCEFLPSTZ0123456789$#+=<>_^~{}\\',
        5: 'mwADGHKMNOQRUVWXY&%@',
      },
    },
    font: { family: 'IBM Plex Serif', weight: 400, sizePt: 11, fallbacks: ['Courier Prime', 'Cutive Mono'], xScale: 1, spreadPt: 0.06 },
    charset: { mode: 'full', native: '', missing: [], hints: {} },
    jitter: { baselinePt: 0.05, rotationDeg: 0.08, xPt: 0.04, capsBaselineOffsetPt: 0 },
    ink: { baseDensity: 0.97, variance: 0.03, pressureSensitivity: 0, unevenMask: 'none', bleedPx: 0.18,
      ribbonWearRate: 0.00004, ribbonFloor: 0.7, film: true, colors: ['black'] },
    defects: {},
    mechanics: { slackPt: [0.2, 0.1], hammerRiseMs: 30, hammerReturnMs: 50, returnMs: 260, bellColsBeforeMargin: 8,
      jamWindowMs: null, keyRepeat: [' ', 'Backspace', 'x', '.', '-', '_'], fanSlots: 44 },
    correction: 'fluid',
    sound: {
      style: 'ebar', master: 0.8, body: 0.9, rattle: 0.55,
      thock: { cutoff: 2600, bodyHz: 240, decay: 0.04, gain: 0.55 },
      strike: { partials: [1700, 2600, 3500], decay: 0.035, knockHz: 140, brightness: 0.62 },
      space: { bodyHz: 190 },
      bell: { baseHz: 1500, ratios: [1, 2.76, 5.4], decay: 1.1 },
      ret: { ticks: 8, slideCutoff: 900, stopHz: 90 },
      hum: { hz: 60, gain: 0.04 },
    },
    theme: { desk: 'walnut', lampWarmth: 0.6 },
  },

  // ── Bottom of the barrel ───────────────────────────────────────────────
  {
    id: 'lettera82', group: 'worst', name: 'Olivetti Lettera 82', era: '1980s plastic portable · typebar',
    blurb: "Ranked among the worst portables ever made. Type fast and letters land crooked, the shift sometimes doesn't fully drop, and it jams easily.",
    kind: 'typebar', pitchCpi: 10,
    font: { family: 'Courier Prime', weight: 400, sizePt: 12, fallbacks: ['Cutive Mono', 'IBM Plex Mono'], xScale: 0.98, spreadPt: 0.12 },
    charset: { mode: 'full', native: 'àèéìòùç', missing: [], hints: {} },
    jitter: { baselinePt: 0.45, rotationDeg: 0.8, xPt: 0.3, capsBaselineOffsetPt: 0.3 },
    ink: { baseDensity: 0.84, variance: 0.22, pressureSensitivity: 0.5, unevenMask: 'right', bleedPx: 0.42,
      ribbonWearRate: 0.00016, ribbonFloor: 0.42, film: false, colors: ['black', 'red'] },
    defects: { k: { rotationDeg: 0.9 }, y: { baselinePt: 0.5 }, e: { fillCounter: 0.3 } },
    mechanics: { slackPt: [1.2, 0.55], hammerRiseMs: 58, hammerReturnMs: 84, returnMs: 360, bellColsBeforeMargin: 7,
      jamWindowMs: 64, keyRepeat: false, fanSlots: 44,
      // Wobbly segment: strikes closer together than this land out of line.
      rush: { ms: 150, xPt: 1.3, yPt: 1.1 },
      // Chance a capital prints half-shifted (raised, top clipped).
      shiftSlip: 0.16 },
    correction: 'fluid',
    sound: {
      master: 0.85, body: 0.7, rattle: 1.5,
      thock: { cutoff: 4000, bodyHz: 360, decay: 0.03, gain: 1.1 },
      strike: { partials: [2500, 3400, 4500], decay: 0.05, knockHz: 165, brightness: 0.95 },
      space: { bodyHz: 290 },
      bell: { baseHz: 3100, ratios: [1, 2.76, 5.4], decay: 0.7 },
      ret: { ticks: 18, slideCutoff: 1800, stopHz: 150 },
    },
    theme: { desk: 'linen', lampWarmth: 0.55 },
  },
  {
    id: 'royalclassic', group: 'worst', name: 'Royal Classic', era: '2010s–today new portable · typebar',
    blurb: "Sold new today, and collectors' pick for the worst. Bent typebars print crooked letters, the line spacing slips, the plastic shell rattles.",
    kind: 'typebar', pitchCpi: 10,
    font: { family: 'Cutive Mono', weight: 400, sizePt: 12, fallbacks: ['Courier Prime', 'IBM Plex Mono'], xScale: 1.04, spreadPt: 0.3 },
    charset: { mode: 'full', native: '', missing: [], hints: {} },
    jitter: { baselinePt: 0.55, rotationDeg: 1.2, xPt: 0.36, capsBaselineOffsetPt: 0.6 },
    ink: { baseDensity: 0.82, variance: 0.3, pressureSensitivity: 0.55, unevenMask: 'top', bleedPx: 0.5,
      ribbonWearRate: 0.00018, ribbonFloor: 0.4, film: false, colors: ['black', 'red'] },
    // Bent typebars: these letters always land off.
    defects: {
      a: { baselinePt: 0.7, rotationDeg: -1.4 }, c: { xPt: 0.6 }, d: { baselinePt: -0.6, rotationDeg: 1.2 },
      g: { baselinePt: 0.9 }, h: { xPt: -0.5, rotationDeg: 1 }, k: { baselinePt: -0.8 }, n: { rotationDeg: -1.1 },
      o: { fillCounter: 0.4 }, p: { baselinePt: 0.6, xPt: 0.5 }, r: { rotationDeg: 1.6 },
      s: { baselinePt: -0.7, xPt: -0.4 }, w: { rotationDeg: -1.2, baselinePt: 0.5 }, y: { xPt: 0.7 },
      E: { baselinePt: -0.9 }, T: { rotationDeg: 1.5 },
    },
    mechanics: { slackPt: [1.3, 0.6], hammerRiseMs: 60, hammerReturnMs: 88, returnMs: 400, bellColsBeforeMargin: 8,
      jamWindowMs: 60, keyRepeat: false, fanSlots: 44,
      // Chance a carriage return advances half a line short.
      lineSlip: 0.14 },
    correction: 'fluid',
    sound: {
      master: 0.9, body: 0.6, rattle: 1.8,
      thock: { cutoff: 4200, bodyHz: 400, decay: 0.03, gain: 1.15 },
      strike: { partials: [2700, 3700, 4800], decay: 0.06, knockHz: 175, brightness: 1 },
      space: { bodyHz: 310 },
      bell: { baseHz: 2800, ratios: [1, 2.76, 5.4], decay: 0.9 },
      ret: { ticks: 16, slideCutoff: 1900, stopHz: 160 },
    },
    theme: { desk: 'birch', lampWarmth: 0.5 },
  },

  // ── Modern ─────────────────────────────────────────────────────────────
  {
    id: 'nakajima', group: 'modern', name: 'Nakajima WPT-150', era: '2010s–today electronic · daisywheel',
    blurb: 'A new electronic. Type into its one-line display and fix mistakes there; Return prints the whole line in a burst. Alt+Shift+L switches to direct printing.',
    kind: 'daisy', pitchCpi: 10,
    font: { family: 'PT Mono', weight: 400, sizePt: 12, fallbacks: ['Courier Prime', 'IBM Plex Mono'], xScale: 1, spreadPt: 0.08 },
    charset: { mode: 'full', native: 'äöüÄÖÜßéèàçñ', missing: [], hints: {} },
    jitter: { baselinePt: 0.03, rotationDeg: 0.05, xPt: 0.03, capsBaselineOffsetPt: 0 },
    ink: { baseDensity: 0.95, variance: 0.03, pressureSensitivity: 0, unevenMask: 'none', bleedPx: 0.2,
      ribbonWearRate: 0.00005, ribbonFloor: 0.7, film: true, colors: ['black'] },
    defects: {},
    mechanics: { slackPt: [0.1, 0.05], hammerRiseMs: 22, hammerReturnMs: 40, returnMs: 520, bellColsBeforeMargin: 8,
      jamWindowMs: null, keyRepeat: [' ', 'Backspace', 'x', '.', '-', '_', '='], fanSlots: 0,
      minGapMs: 75, printMs: 85, lineMemory: true },
    correction: 'liftoff',
    sound: {
      style: 'daisy', master: 0.8, body: 0.5, rattle: 0.7,
      thock: { cutoff: 3000, bodyHz: 300, decay: 0.02, gain: 0.35 },
      strike: { partials: [2600, 3800], decay: 0.02, knockHz: 200, brightness: 0.85 },
      space: { bodyHz: 260 },
      bell: { baseHz: 2730, ratios: [1], decay: 0.12, beep: 1 },
      ret: { ticks: 0, motor: true, slideCutoff: 1400, stopHz: 140 },
    },
    theme: { desk: 'laminate', lampWarmth: 0.35 },
  },
  {
    id: 'swintec', group: 'modern', name: 'Swintec 2410CC', era: '1980s–today electronic · clear case',
    blurb: 'See-through electronic made for US prisons so nothing can hide inside; still sold. No memory, every key prints at once, two beeps near the margin.',
    kind: 'daisy', pitchCpi: 12,
    font: { family: 'IBM Plex Mono', weight: 400, sizePt: 10, fallbacks: ['PT Mono', 'Courier Prime'], xScale: 1, spreadPt: 0.12 },
    charset: { mode: 'full', native: '', missing: [], hints: {} },
    jitter: { baselinePt: 0.06, rotationDeg: 0.08, xPt: 0.05, capsBaselineOffsetPt: 0 },
    ink: { baseDensity: 0.94, variance: 0.04, pressureSensitivity: 0, unevenMask: 'none', bleedPx: 0.22,
      ribbonWearRate: 0.00005, ribbonFloor: 0.7, film: true, colors: ['black'] },
    defects: {},
    mechanics: { slackPt: [0.15, 0.07], hammerRiseMs: 24, hammerReturnMs: 42, returnMs: 480, bellColsBeforeMargin: 8,
      jamWindowMs: null, keyRepeat: [' ', 'Backspace', 'x', '.', '-', '_', '='], fanSlots: 0, minGapMs: 70 },
    correction: 'liftoff',
    sound: {
      style: 'daisy', master: 0.85, body: 0.45, rattle: 1.3,
      thock: { cutoff: 3400, bodyHz: 320, decay: 0.02, gain: 0.45 },
      strike: { partials: [2900, 4200], decay: 0.02, knockHz: 210, brightness: 0.95 },
      space: { bodyHz: 280 },
      bell: { baseHz: 3150, ratios: [1], decay: 0.09, beep: 2 },
      ret: { ticks: 0, motor: true, slideCutoff: 1500, stopHz: 150 },
    },
    theme: { desk: 'steel', lampWarmth: 0.3 },
  },

  // ── Oddballs ───────────────────────────────────────────────────────────
  {
    id: 'sholes', group: 'odd', name: 'Sholes & Glidden', era: '1874 · the first typewriter',
    blurb: "The first commercial typewriter. CAPITALS ONLY, no 0 or 1, and it types on the underside of the platen: you don't see a line until you roll it up.",
    kind: 'typebar', pitchCpi: 10, capsOnly: true,
    font: { family: 'Special Elite', weight: 400, sizePt: 12, fallbacks: ['Courier Prime', 'Cutive Mono'], xScale: 1, spreadPt: 0.15 },
    charset: {
      mode: 'custom', native: '',
      missing: ['0', '1', '!', '@', '#', '*', '+', '=', '<', '>', '[', ']', '{', '}', '|', '\\', '~', '^', '`', '_', '"'],
      hints: {
        '0': 'No 0 on the Sholes & Glidden — use a capital O',
        '1': 'No 1 on the Sholes & Glidden — use a capital I',
        '!': "No ! key — type ' then Backspace then .",
      },
    },
    jitter: { baselinePt: 0.5, rotationDeg: 0.9, xPt: 0.3, capsBaselineOffsetPt: 0 },
    ink: { baseDensity: 0.9, variance: 0.2, pressureSensitivity: 0.5, unevenMask: 'bottom', bleedPx: 0.55,
      ribbonWearRate: 0.00015, ribbonFloor: 0.45, film: false, colors: ['black'] },
    defects: { R: { baselinePt: 0.4 }, A: { rotationDeg: 0.6 }, S: { chips: [{ x: 0.35, y: -0.55, r: 0.4 }] } },
    mechanics: { slackPt: [1.0, 0.45], hammerRiseMs: 80, hammerReturnMs: 110, returnMs: 520, bellColsBeforeMargin: 8,
      jamWindowMs: 90, keyRepeat: false, fanSlots: 44,
      // Understrike: the print line sits under the platen, this many points of paper out of sight.
      blindPt: 46 },
    correction: 'fluid',
    sound: {
      style: 'iron', master: 1, body: 1.5, rattle: 1.3,
      thock: { cutoff: 1800, bodyHz: 140, decay: 0.08, gain: 1.2 },
      strike: { partials: [1300, 1950, 2900], decay: 0.09, knockHz: 88, brightness: 0.45 },
      space: { bodyHz: 120 },
      bell: { baseHz: 1300, ratios: [1, 2.76, 5.4, 8.93], decay: 2.4 },
      ret: { ticks: 10, treadle: true, slideCutoff: 650, stopHz: 70 },
    },
    theme: { desk: 'mahogany', lampWarmth: 0.95 },
  },
  {
    id: 'hammond', group: 'odd', name: 'Hammond Multiplex', era: '1910s · swappable type shuttle',
    blurb: 'No typebars: a curved type shuttle turns into place and a hammer strikes the paper from behind. Alt+I swaps the upright and italic shuttles mid-line.',
    kind: 'shuttle', pitchCpi: 10,
    faces: ['Upright', 'Italic'],
    font: { family: 'Xanh Mono', weight: 400, sizePt: 12, fallbacks: ['Courier Prime', 'Cutive Mono'], xScale: 1, spreadPt: 0.12, italic: true },
    charset: { mode: 'full', native: '', missing: [], hints: {} },
    jitter: { baselinePt: 0.12, rotationDeg: 0.25, xPt: 0.1, capsBaselineOffsetPt: 0.05 },
    ink: { baseDensity: 0.88, variance: 0.06, pressureSensitivity: 0, unevenMask: 'none', bleedPx: 0.4,
      ribbonWearRate: 0.00012, ribbonFloor: 0.45, film: false, colors: ['black', 'red'] },
    defects: {},
    mechanics: { slackPt: [0.5, 0.25], hammerRiseMs: 70, hammerReturnMs: 70, returnMs: 430, bellColsBeforeMargin: 8,
      jamWindowMs: null, keyRepeat: false, fanSlots: 0 },
    correction: 'fluid',
    sound: {
      style: 'hammond', master: 0.9, body: 1, rattle: 0.8,
      thock: { cutoff: 1700, bodyHz: 170, decay: 0.07, gain: 1.1 },
      strike: { partials: [1400, 2100], decay: 0.04, knockHz: 110, brightness: 0.5 },
      space: { bodyHz: 160 },
      bell: { baseHz: 1800, ratios: [1, 2.76, 5.4, 8.93], decay: 1.6 },
      ret: { ticks: 22, slideCutoff: 850, stopHz: 90 },
    },
    theme: { desk: 'oak', lampWarmth: 0.85 },
  },
  {
    id: 'noiseless', group: 'odd', name: 'Remington Noiseless', era: '1930s portable · noiseless typebar',
    blurb: "Remington's quiet one: the typebar is pressed against the paper instead of thrown at it, so you hear a soft thud, not a clack. Crisp, slightly lighter print.",
    kind: 'typebar', pitchCpi: 10,
    font: { family: 'Courier Prime', weight: 400, sizePt: 12, fallbacks: ['Cutive Mono', 'IBM Plex Mono'], xScale: 1, spreadPt: 0 },
    charset: { mode: 'full', native: '', missing: [], hints: {} },
    jitter: { baselinePt: 0.18, rotationDeg: 0.3, xPt: 0.12, capsBaselineOffsetPt: 0.08 },
    ink: { baseDensity: 0.8, variance: 0.08, pressureSensitivity: 0.15, unevenMask: 'none', bleedPx: 0.24,
      ribbonWearRate: 0.00012, ribbonFloor: 0.45, film: false, colors: ['black', 'red'] },
    defects: { m: { faint: 'right' } },
    mechanics: { slackPt: [0.7, 0.3], hammerRiseMs: 78, hammerReturnMs: 80, returnMs: 380, bellColsBeforeMargin: 8,
      jamWindowMs: 70, keyRepeat: false, fanSlots: 44 },
    correction: 'fluid',
    sound: {
      style: 'noiseless', master: 0.75, body: 1.1, rattle: 0.4,
      thock: { cutoff: 1600, bodyHz: 180, decay: 0.05, gain: 0.6 },
      strike: { partials: [1200, 1800], decay: 0.03, knockHz: 100, brightness: 0.2 },
      space: { bodyHz: 150 },
      bell: { baseHz: 1900, ratios: [1, 2.76, 5.4, 8.93], decay: 1.2 },
      ret: { ticks: 20, slideCutoff: 700, stopHz: 85 },
    },
    theme: { desk: 'walnut', lampWarmth: 0.8 },
  },
  {
    id: 'valentine', group: 'odd', name: 'Olivetti Valentine', era: '1969 design icon · typebar',
    blurb: "Ettore Sottsass's red plastic portable, more pop art than office tool. Lettera 32-style action in a rattlier shell, typing in Lekton, a face drawn from Olivetti type.",
    kind: 'typebar', pitchCpi: 10,
    font: { family: 'Lekton', weight: 400, sizePt: 12, fallbacks: ['Courier Prime', 'IBM Plex Mono'], xScale: 1, spreadPt: 0.18 },
    charset: { mode: 'full', native: 'àèéìòùÀÈÉÌÒÙ', missing: [], hints: {} },
    jitter: { baselinePt: 0.22, rotationDeg: 0.4, xPt: 0.15, capsBaselineOffsetPt: 0.06 },
    ink: { baseDensity: 0.88, variance: 0.12, pressureSensitivity: 0.34, unevenMask: 'left', bleedPx: 0.36,
      ribbonWearRate: 0.00011, ribbonFloor: 0.45, film: false, colors: ['black', 'red'] },
    defects: {},
    mechanics: { slackPt: [0.85, 0.38], hammerRiseMs: 48, hammerReturnMs: 66, returnMs: 300, bellColsBeforeMargin: 8,
      jamWindowMs: 42, keyRepeat: false, fanSlots: 44 },
    correction: 'fluid',
    sound: {
      master: 0.85, body: 0.8, rattle: 1.3,
      thock: { cutoff: 3700, bodyHz: 330, decay: 0.035 },
      strike: { partials: [2100, 3200, 4100], decay: 0.045, knockHz: 140, brightness: 0.92 },
      space: { bodyHz: 240 },
      bell: { baseHz: 2450, ratios: [1, 2.76, 5.4, 8.93], decay: 1.1 },
      ret: { ticks: 18, slideCutoff: 1400, stopHz: 125 },
    },
    theme: { desk: 'valentine', lampWarmth: 0.5 },
  },

  // ── Top of the line (added later, kept last so the Alt+number shortcuts stay put) ──
  {
    id: 'adler', group: 'top', name: 'Adler Standard', era: '1930s–40s German office standard · typebar',
    blurb: "Frankfurt's office workhorse, a close cousin of the Triumph standard. Heavy, steady and loud: a tall, close-set pica with sharp serifs, German umlauts on the keys, a long carriage.",
    kind: 'typebar', pitchCpi: 10,
    // Tall, close-set pica: a little taller and narrower than the face draws (matched to a real sample).
    // Its impression: heavy horizontal strokes (heaviest at the bottom), slim uprights.
    font: { family: 'Special Elite', weight: 400, sizePt: 13, fallbacks: ['Courier Prime', 'Cutive Mono'], xScale: 0.9, yScale: 1.12, spreadPt: 0,
      stroke: { thinX: 0.34, down: 0.34, up: 0.13 } },
    charset: { mode: 'full', native: 'äöüÄÖÜß', missing: [], hints: {} },
    jitter: { baselinePt: 0.22, rotationDeg: 0.4, xPt: 0.15, capsBaselineOffsetPt: 0.12 },
    ink: { baseDensity: 0.94, variance: 0.16, pressureSensitivity: 0.38, unevenMask: 'left', bleedPx: 0.45,
      ribbonWearRate: 0.00012, ribbonFloor: 0.45, film: false, colors: ['black', 'red'] },
    defects: { e: { fillCounter: 0.25 } },
    mechanics: { slackPt: [0.6, 0.3], hammerRiseMs: 56, hammerReturnMs: 74, returnMs: 460, bellColsBeforeMargin: 8,
      jamWindowMs: 40, keyRepeat: false, fanSlots: 44 },
    correction: 'fluid',
    sound: {
      master: 1, body: 1.4, rattle: 0.8,
      thock: { cutoff: 2200, bodyHz: 180, decay: 0.065 },
      strike: { partials: [1450, 2150, 3000], decay: 0.065, knockHz: 90, brightness: 0.5 },
      space: { bodyHz: 140 },
      bell: { baseHz: 1550, ratios: [1, 2.76, 5.4, 8.93], decay: 2 },
      ret: { ticks: 32, slideCutoff: 700, stopHz: 70 },
    },
    theme: { desk: 'linoleum', lampWarmth: 0.8 },
  },
];

export const GROUPS = [
  ['classic', 'Classics'],
  ['top', 'Top of the line'],
  ['worst', 'Bottom of the barrel'],
  ['modern', 'Modern'],
  ['odd', 'Oddballs'],
];

const byId = new Map(MACHINES.map((m) => [m.id, m]));
export const machineById = (id) => byId.get(id) || MACHINES[1];
export const DEFAULT_MACHINE = 'olivetti';

/** Machines whose print element travels along a still platen (camera follows the element, not the paper). */
export const travels = (p) => p.kind === 'element' || p.kind === 'daisy';

/** Font size (pt) for a machine at a pitch: pica 12 pt, elite 10 pt. */
export function fontSizeFor(m, cpi) {
  const p = typeof m === 'string' ? machineById(m) : m;
  if (Math.abs(cpi - p.pitchCpi) < 0.01 || p.proportional) return p.font.sizePt;
  if (cpi === 12) return 10;
  if (cpi === 10) return 12;
  return Math.round((120 / cpi) * 10) / 10;
}

/** Proportional escapement: the width of a character in points, or null on fixed-pitch machines. */
export function propWidth(p, ch) {
  const P = p.proportional;
  if (!P) return null;
  if (!P._map) {
    P._map = new Map();
    for (const [u, chars] of Object.entries(P.units)) for (const c of chars) P._map.set(c, Number(u));
  }
  let u = P._map.get(ch);
  if (u == null) {
    const d = decompose(ch);
    u = (d && P._map.get(d.base)) || (ch === ' ' ? P.space : P.def);
  }
  return (u * 72) / P.upi;
}

/** What a caps-only machine prints for a key. */
export function capsOf(p, ch) {
  if (!p.capsOnly) return ch;
  const u = ch.toUpperCase();
  return [...u].length === 1 ? u : ch;
}

// ── Characters, accents, charsets ────────────────────────────────────────

const COMBINING_TO_SPACING = {
  '́': '´', '̀': '`', '̂': '^', '̈': '¨', '̋': '˝',
  '̃': '~', '̌': 'ˇ', '̆': '˘', '̊': '˚', '̧': '¸',
  '̨': '˛', '̄': '¯',
};
const SPACING_TO_COMBINING = Object.fromEntries(Object.entries(COMBINING_TO_SPACING).map(([a, b]) => [b, a]));
SPACING_TO_COMBINING["'"] = '́';
SPACING_TO_COMBINING['"'] = '̈';

/** Split an accented letter into base + spacing accents, or null if not decomposable. */
export function decompose(ch) {
  const nfd = ch.normalize('NFD');
  if (nfd.length < 2) return null;
  const base = nfd[0];
  const accents = [];
  for (const c of nfd.slice(1)) {
    const sp = COMBINING_TO_SPACING[c];
    if (!sp) return null;
    accents.push(sp);
  }
  return { base, accents, below: nfd.slice(1).split('').map((c) => c === '̧' || c === '̨') };
}

export function isSpacingAccent(ch) { return ch in SPACING_TO_COMBINING && ch !== "'" && ch !== '"'; }

/** Compose a spacing accent (struck first) with a base letter, for text export. */
export function composeAccent(accent, base) {
  const comb = SPACING_TO_COMBINING[accent];
  if (!comb) return null;
  const c = (base + comb).normalize('NFC');
  return c.length === 1 ? c : null;
}

/** Characters a machine has keys for. */
export function machineCharset(p) {
  if (p._charset) return p._charset;
  const set = new Set(ASCII);
  for (const m of p.charset.missing) set.delete(m);
  for (const c of p.charset.native) set.add(c);
  p._charset = set;
  return set;
}

/** Native = printed straight from the type slug (not synthesized from an accent overstrike). */
export function isNative(p, ch) {
  if (ch.charCodeAt(0) < 128) return true;
  return p.charset.native.includes(ch);
}

/** Typographic characters normalized to what a typewriter has (used by auto-type). */
export function typewriterize(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[–—−]/g, '-')
    .replace(/…/g, '...')
    .replace(/[   ]/g, ' ')
    .replace(/•/g, '*');
}

/** Workarounds for a strict machine missing a key (used by auto-type). */
export function substituteFor(p, ch) {
  const set = machineCharset(p);
  if (set.has(ch)) return [ch];
  if (ch === '1' && p.capsOnly) return ['I'];
  if (ch === '1' && set.has('l')) return ['l'];
  if (ch === '0' && set.has('O')) return ['O'];
  if (ch === '!' && set.has("'") && set.has('.')) return ["'", '\b', '.'];
  const d = decompose(ch);
  if (d && set.has(d.base)) return [d.base];
  return [];
}

// ── Typebar fan ─────────────────────────────────────────────────────────

const FAN_COLUMNS = [
  ['1', 'q', 'a', 'z'], ['2', 'w', 's', 'x'], ['3', 'e', 'd', 'c'], ['4', 'r', 'f', 'v'],
  ['5', 't', 'g', 'b'], ['6', 'y', 'h', 'n'], ['7', 'u', 'j', 'm'], ['8', 'i', 'k', ','],
  ['9', 'o', 'l', '.'], ['0', 'p', ';', '/'], ['-', '[', "'"], ['='],
];
const FAN = FAN_COLUMNS.flat();
const SHIFT_MAP = {
  '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0',
  '_': '-', '+': '=', '{': '[', '}': '[', ']': '[', ':': ';', '"': "'", '<': ',', '>': '.', '?': '/',
  '§': '1', '´': '=', '`': '=', '~': '1', '|': '/', '\\': '/',
  'ö': '0', 'Ö': '0', 'ü': '-', 'Ü': '-', 'ó': '=', 'Ó': '=', 'ő': '[', 'Ő': '[', 'ú': '[', 'Ú': '[',
  'é': ';', 'É': ';', 'á': "'", 'Á': "'", 'ű': "'", 'Ű': "'", 'í': 'z', 'Í': 'z',
};

/** Slot index (0..43) in the typebar fan for a character. */
export function fanSlot(ch) {
  let c = SHIFT_MAP[ch] || ch;
  let i = FAN.indexOf(c);
  if (i < 0) {
    const lc = c.toLowerCase();
    i = FAN.indexOf(lc);
    if (i < 0) {
      const d = decompose(c);
      if (d) i = FAN.indexOf(d.base.toLowerCase());
    }
  }
  if (i < 0) {
    let h = 0;
    for (const x of ch) h = (h * 31 + x.codePointAt(0)) >>> 0;
    i = h % FAN.length;
  }
  return i;
}
export const FAN_SIZE = FAN.length;

// ── Paper ───────────────────────────────────────────────────────────────

export const PAPER_SIZES = {
  A4: { w: 595.28, h: 841.89, label: 'A4 (210 × 297 mm)' },
  Letter: { w: 612, h: 792, label: 'US Letter (8.5 × 11 in)' },
};

export const PAPERS = {
  bond: { id: 'bond', name: 'Bond', blurb: 'Warm white, fine fibres, faint laid lines', base: [246, 243, 234], grain: 0.05, coarse: 0, laid: true, alpha: 1, bleedMul: 1 },
  cream: { id: 'cream', name: 'Cream', blurb: 'Ivory, slightly coarser', base: [240, 232, 210], grain: 0.07, coarse: 0.5, laid: false, alpha: 1, bleedMul: 1.1 },
  aged: { id: 'aged', name: 'Aged', blurb: 'Yellowed edges, foxing, soft vignette', base: [236, 224, 192], grain: 0.075, coarse: 0.6, laid: false, alpha: 1, bleedMul: 1.15, aged: true },
  onion: { id: 'onion', name: 'Onionskin', blurb: 'Thin and translucent; ink bleeds more', base: [244, 242, 235], grain: 0.035, coarse: 0, laid: false, alpha: 0.86, bleedMul: 1.55, onion: true },
  // Ruled papers: rules every 24 pt from the first typing line, so double-spaced type sits on them.
  legal: { id: 'legal', name: 'Legal pad', blurb: 'Yellow, ruled, with a red double margin line', base: [250, 238, 160], grain: 0.045, coarse: 0.2, laid: false, alpha: 1, bleedMul: 1.15,
    rules: { color: [92, 140, 190, 0.5], spacing: 24, firstAbove: 1 }, marginLine: { x: 62, double: 3, color: [212, 70, 64, 0.62] }, topBand: 52 },
  notebook: { id: 'notebook', name: 'Notebook', blurb: 'White, ruled, with a red margin and punched holes', base: [249, 249, 246], grain: 0.035, coarse: 0, laid: false, alpha: 1, bleedMul: 1.1,
    rules: { color: [118, 160, 205, 0.55], spacing: 24, firstAbove: 1 }, marginLine: { x: 64, color: [224, 92, 98, 0.55] }, holes: true },
};

// ── Realism presets ─────────────────────────────────────────────────────

export const PRESETS = {
  authentic: { strict: true, jams: true, undo: false, wear: 'full', marginLock: 'hard', imperfection: 1, marker: false, instantInk: false, blind: true, clog: true },
  comfortable: { strict: false, jams: false, undo: true, wear: 'gentle', marginLock: 'hard', imperfection: 0.8, marker: true, instantInk: false, blind: true, clog: true },
  modern: { strict: false, jams: false, undo: true, wear: 'off', marginLock: 'soft', imperfection: 0.5, marker: true, instantInk: true, blind: false, clog: false },
};
export const PRESET_NAMES = { authentic: 'Authentic', comfortable: 'Comfortable', modern: 'Modern' };

/** Effective toggles: the preset's group, then per-document overrides. */
export function togglesFor(settings) {
  const base = PRESETS[settings.preset] || PRESETS.comfortable;
  return { caret: false, jamWindowMs: null, ...base, ...(settings.overrides || {}) };
}
export const WEAR_MUL = { full: 1, gentle: 0.5, off: 0 };

/** Ribbon colours, in storage order (strike events store the index: old documents only have 0 and 1). */
export const RIBBONS = ['black', 'red', 'blue', 'purple', 'green', 'brown'];
/** Colours a spool can be; 'red' is only ever the second half of a two-colour ribbon. */
export const SPOOLS = [['black', 'Black'], ['blue', 'Blue'], ['purple', 'Purple'], ['green', 'Green'], ['brown', 'Brown']];

/** Stamp-pad inks: brighter and more saturated than ribbon ink. */
export const STAMP_INKS = { red: '#b8212b', blue: '#22489a', purple: '#5b3a8e', black: '#1f1f22', green: '#2b6c3d' };
export const STAMP_STYLES = ['box', 'double', 'round', 'bars', 'date', 'plain'];

/** The stamps in the tray: [label lines, style, default ink]. Generic office and classification wording only. */
export const STAMPS = [
  [['APPROVED'], 'double', 'blue'],
  [['REJECTED'], 'box', 'red'],
  [['DENIED'], 'double', 'red'],
  [['REDACTED'], 'box', 'black'],
  [['TOP SECRET'], 'bars', 'red'],
  [['SECRET'], 'double', 'red'],
  [['CONFIDENTIAL'], 'box', 'red'],
  [['CLASSIFIED'], 'round', 'red'],
  [['DECLASSIFIED'], 'box', 'black'],
  [['EYES ONLY'], 'bars', 'red'],
  [['SANITIZED', 'COPY'], 'double', 'black'],
  [['RECEIVED', '@date'], 'date', 'purple'],
  [['URGENT'], 'round', 'red'],
  [['DRAFT'], 'box', 'red'],
  [['FILE COPY'], 'plain', 'purple'],
  [['VOID'], 'double', 'red'],
  [['PAID', '@date'], 'date', 'red'],
  [['COPY'], 'plain', 'black'],
];
/** Exemption codes written beside redactions on released files. */
export const REDACTION_CODES = ['(b)(1)', '(b)(3)', '(b)(5)', '(b)(6)', '(b)(7)(C)'];

export const INK_COLORS = {
  black: '#16151b',
  red: '#c43a1e',
  blue: '#1c3c86',
  purple: '#4a2c7c',
  green: '#1f5b3c',
  brown: '#5b3a22',
  carbonBlue: '#1b2552',
  carbonPurple: '#47286a',
};

export const DESKS = {
  walnut: { name: 'Walnut', light: [74, 50, 34], dark: [38, 25, 17] },
  linen: { name: 'Charcoal linen', light: [62, 62, 64], dark: [27, 27, 29] },
  oak: { name: 'Smoked oak', light: [86, 66, 48], dark: [44, 33, 24] },
  laminate: { name: 'Office laminate', light: [58, 64, 62], dark: [26, 30, 29] },
  birch: { name: 'Flat-pack birch', light: [118, 94, 66], dark: [60, 47, 33] },
  steel: { name: 'Painted steel', light: [78, 86, 92], dark: [34, 38, 42] },
  mahogany: { name: 'Mahogany', light: [84, 38, 28], dark: [42, 18, 13] },
  valentine: { name: 'Valentine red', light: [150, 30, 26], dark: [78, 14, 12] },
  linoleum: { name: 'Office linoleum', light: [54, 68, 58], dark: [24, 31, 26] },
  blotter: { name: 'Green leather blotter', light: [74, 50, 34], dark: [38, 25, 17] },
};
