// Marking for typing assignments: errors by word, five strokes to a word, ten words off per error.
import { score, grade, wordsOf } from '../js/features/lessons.js';
import { LETTERS, DRAFTS, TELEGRAMS, parseDraft } from '../js/features/lesson-texts.js';

const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
const src = wordsOf('Dear Sirs, Please send us by return post two dozen black ribbons.');
const run = (s, o) => score(wordsOf(s), src, { ms: 60000, ...o });
if (run('Dear Sirs, Please send us by return post two dozen black ribbons.').errors !== 0) fail('perfect copy has errors');
if (run('Dear Sirs, Please send su by return post two dozen black ribbons.').errors !== 1) fail('one wrong word');
if (run('Dear Sirs, Please send by return post two dozen black ribbons.').errors !== 1) fail('one missing word');
if (run('Dear Sirs, Please please send us by return post two dozen black ribbons.').errors !== 1) fail('one extra word');
const mid = run('Dear Sirs, Please send us by ret', { finished: false });
if (mid.errors !== 0 || mid.typed !== 6) fail('a half-typed last word should not count');
const one = run('Dear Sirs, Please send su by return post two dozen black ribbons.');
if (Math.round(one.net) !== Math.round(one.gross - 10)) fail('net should be ten words off per error, per minute');
if (score(wordsOf('No. l947'), wordsOf('No. 1947'), { ms: 60000 }).errors !== 0) fail('l for 1 is allowed');
if (score(wordsOf('arrive friday stop'), wordsOf('ARRIVE FRIDAY STOP'), { ms: 60000, caseless: true }).errors !== 0) fail('telegrams ignore case');
if (grade({ typed: 10, accuracy: 0.8, net: 10 }) !== 'SEE ME') fail('grade');
// Every piece types on any machine; letters and drafts keep their lines within a line at ten to the inch.
// (Telegrams come off the tape as one run of words: you return wherever the bell says.)
const laid = [...LETTERS.map((l) => l.text), ...DRAFTS.map((d) => parseDraft(d.text).target)];
for (const t of [...laid, ...TELEGRAMS.map((x) => x.text)]) if (/[^\x20-\x7e\n]/.test(t)) fail('a piece has characters a typewriter lacks');
for (const t of laid) for (const line of t.split('\n')) if (line.length > 56) fail(`line too long: ${line}`);
console.log('lessons', process.exitCode ? 'FAILED' : 'ok');
