// Helpers shared by the desk tools (Props and its mixins).

export const TAU = Math.PI * 2;
export const HOT_MS = 6 * 60 * 1000; // steam for the first few minutes
export const HELD_ANGLE = 2.2;       // a right hand: tip down-left, the end up-right
export const HAS_KEYBOARD = matchMedia('(hover: hover) and (pointer: fine)').matches;
export const r1 = (v) => Math.round(v * 10) / 10;
export const isDesk = (id) => id === 'pencil' || id === 'pen';
/** Tools that work along the typed letters: a click takes one letter, a drag runs along them. */
export const isCellTool = (id) => id === 'fluid' || id === 'eraser';
export const LOUPE_MAGS = [3, 6, 12];
export const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** Today, the way a date stamp prints it: 27 NOV 2026. */
export function stampDate(d = new Date()) { return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; }
export const resolveLines = (lines) => lines.map((l) => (l === '@date' ? stampDate() : l));
export const seed = () => (Math.random() * 4294967296) >>> 0;
