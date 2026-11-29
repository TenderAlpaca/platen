import { createDoc, Derivation, docText, colOf, pitchOf, rightCol, bellCol, encodeEvent, decodeEvent, leftCol } from '../js/model.js';
const doc = createDoc({ id: 'd1', title: 't', machine: 'olivetti', seed: 42 });
const D = new Derivation(doc);
let t = 1;
const S = () => D.state;
const x0 = S().x;
for (const ch of 'Hello, world.') D.append(ch === ' ' ? { t: t++, k: 'space' } : { t: t++, k: 'strike', ch, m: 'olivetti', ribbon: 'black', p: 0.9, seed: t * 7 });
console.log('cols advanced', Math.round((S().x - x0) / pitchOf(S())), 'expected 13');
console.log('text:', JSON.stringify(docText(S())));
// bell: type until margin
let bells = 0;
D.append({ t: t++, k: 'return' });
console.log('leftCol', leftCol(S()), 'rightCol', rightCol(S()), 'bellCol', bellCol(S()));
for (let i = 0; i < 80; i++) { const fx = D.append({ t: t++, k: 'strike', ch: 'x', m: 'olivetti', ribbon: 'black', p: 1, seed: i }); if (fx.bell) bells++; }
console.log('bells on line', bells);
// undo
const nBefore = S().pages[0].marks.length;
const fx = D.append({ t: t++, k: 'undo' });
console.log('undo removed', fx.removed.k, 'marks', nBefore, '->', S().pages[0].marks.length, 'dirty', fx.dirty.length);
// fluid word
D.append({ t: t++, k: 'return' });
for (const ch of 'abc def') D.append(ch === ' ' ? { t: t++, k: 'space' } : { t: t++, k: 'strike', ch, m: 'olivetti', ribbon: 'black', p: 0.9, seed: t });
const fw = D.append({ t: t++, k: 'correct', mode: 'fluidWord' });
console.log('fluidWord', fw.mark && fw.mark.k, 'x at col', colOf(S()));
D.append({ t: t + 5000, k: 'strike', ch: 'X', m: 'olivetti', ribbon: 'black', p: 1, seed: 9 });
console.log('text after:', JSON.stringify(docText(S()).split('\n').slice(-1)[0]));
// encode/decode roundtrip
const rt = doc.events.map(e => decodeEvent(JSON.parse(JSON.stringify(encodeEvent(e)))));
const D2 = new Derivation({ ...doc, events: rt });
console.log('roundtrip text equal', docText(D2.state) === docText(S()));
// checkpoints: big doc + undo
for (let i = 0; i < 1200; i++) D.append({ t: t++, k: i % 70 === 69 ? 'return' : 'strike', ch: 'a', m: 'olivetti', ribbon: 'black', p: 1, seed: i });
console.log('checkpoints', D.checkpoints.length, 'applied', D.applied);
const before = docText(S());
D.append({ t: t++, k: 'strike', ch: 'Q', m: 'olivetti', ribbon: 'black', p: 1, seed: 1 });
D.append({ t: t++, k: 'undo' });
console.log('undo restores text', docText(S()) === before);
const D3 = new Derivation(doc);
console.log('full rebuild equal', docText(D3.state) === docText(S()), D3.state.x === S().x, D3.state.half === S().half);
// ── desk tools: correction tab, brushed fluid, eraser, clogged type, brush ──
{
  const doc2 = createDoc({ id: 'tools', title: 'tools', machine: 'olivetti', seed: 7 });
  const T = new Derivation(doc2);
  const st = () => T.state;
  let tt = 10;
  const type = (s) => { for (const ch of s) T.append(ch === ' ' ? { t: tt++, k: 'space' } : { t: tt++, k: 'strike', ch, m: 'olivetti', ribbon: 'black', p: 1, seed: tt }); };
  type('brwn fox');
  for (let i = 0; i < 3; i++) T.append({ t: tt++, k: 'back' });
  T.append({ t: tt++, k: 'ctab', on: true });
  type('fox');
  T.append({ t: tt++, k: 'ctab', on: false });
  for (let i = 0; i < 3; i++) T.append({ t: tt++, k: 'back' });
  type('cat');
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  if (docText(st()) !== 'brwn cat') fail(`correction tab text: ${JSON.stringify(docText(st()))}`);
  const pg = st().pages[0], y = pg.marks[0].y, p = pitchOf(st()), x0 = pg.marks[0].x;
  // Eraser on the w (stored to a tenth of a point, snapped back onto the line), fluid on the b.
  T.append({ t: tt++, k: 'erase', r: [x0 + 2 * p, x0 + 3 * p, Math.round(y * 10) / 10], seed: 3 });
  T.append({ t: tt++, k: 'fluid', r: [x0, x0 + p, Math.round(y * 10) / 10], seed: 4 });
  if (docText(st()) !== ' r n cat') fail(`eraser/fluid text: ${JSON.stringify(docText(st()))}`);
  const f = pg.marks[pg.marks.length - 1];
  if (f.y !== y) fail('fluid not snapped onto the line');
  // Typing straight onto the wet fluid smears; much later, it doesn't.
  T.append({ t: tt++, k: 'moveTo', col: Math.round(x0 / p), halfLine: st().half });
  T.append({ t: tt++, k: 'strike', ch: 'B', m: 'olivetti', ribbon: 'black', p: 1, seed: 1, d: 1 });
  if (!(pg.marks[pg.marks.length - 1].smear > 0.9 && pg.marks[pg.marks.length - 1].wet)) fail('no smear on wet fluid');
  // Clogging: on by config, counts per machine and letter, brushed clean.
  T.append({ t: tt++, k: 'config', c: { clog: true } });
  for (let i = 0; i < 500; i++) T.append({ t: tt++, k: 'strike', ch: 'e', m: 'olivetti', ribbon: 'black', p: 1, seed: i, d: 1 });
  const lv = pg.marks[pg.marks.length - 1].cl;
  if (!(lv > 0.4 && lv < 0.6)) fail(`clog level after 500: ${lv}`);
  T.append({ t: tt++, k: 'clean' });
  T.append({ t: tt++, k: 'strike', ch: 'e', m: 'olivetti', ribbon: 'black', p: 1, seed: 1, d: 1 });
  if (pg.marks[pg.marks.length - 1].cl) fail('still clogged after brushing');
  T.append({ t: tt++, k: 'undo' }); T.append({ t: tt++, k: 'undo' });
  T.append({ t: tt++, k: 'strike', ch: 'e', m: 'olivetti', ribbon: 'black', p: 1, seed: 2, d: 1 });
  if (!(pg.marks[pg.marks.length - 1].cl > 0.4)) fail('undoing the brush should bring the clog back');
  // Encode/decode and a full rebuild give the same marks.
  const rt2 = doc2.events.map((e) => decodeEvent(JSON.parse(JSON.stringify(encodeEvent(e)))));
  const R2 = new Derivation({ ...doc2, events: rt2 });
  const sig = (S) => S.pages[0].marks.map((m) => [m.k, m.ch, m.ct, m.cl, m.smear && Math.round(m.smear * 100), m.y, m.x0, m.x1].join()).join('|');
  if (sig(R2.state) !== sig(st())) fail('desk tools roundtrip differs');
  console.log('desk tools', process.exitCode ? 'FAILED' : 'ok');
}
// ── paper: folds, crumples, the iron, the punch ──
{
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  const doc3 = createDoc({ id: 'paper', title: 'paper', machine: 'olivetti', seed: 9 });
  const P = new Derivation(doc3);
  const st = () => P.state;
  let tt = 10;
  const kinds = (i = 0) => st().pages[i].marks.filter((m) => ['cr', 'cm', 'ir', 'ph'].includes(m.k)).map((m) => m.k).join(',');
  for (const ch of 'Dear Ann') P.append(ch === ' ' ? { t: tt++, k: 'space' } : { t: tt++, k: 'strike', ch, m: 'olivetti', ribbon: 'black', p: 1, seed: tt });
  P.append({ t: tt++, k: 'fold', page: 0, n: 3, seed: 5 });
  P.append({ t: tt++, k: 'fold', page: 0, n: 9, seed: 5 }); // not a fold anyone makes
  if (kinds() !== 'cr') fail(`fold marks: ${kinds()}`);
  // A second sheet, then crumple everything still in the document.
  P.append({ t: tt++, k: 'sheetNew', paper: 'bond', size: 'A4' });
  P.append({ t: tt++, k: 'strike', ch: 'x', m: 'olivetti', ribbon: 'black', p: 1, seed: 1 });
  P.append({ t: tt++, k: 'crumple', page: -1, seed: 6 });
  if (kinds(0) !== 'cr,cm' || kinds(1) !== 'cm') fail(`crumple all: ${kinds(0)} / ${kinds(1)}`);
  if (st().pages[0].marks.find((m) => m.k === 'cm').seed === st().pages[1].marks.find((m) => m.k === 'cm').seed) fail('every sheet crumples its own way');
  P.append({ t: tt++, k: 'iron', page: 1 });
  P.append({ t: tt++, k: 'punch', page: 1, seed: 2 });
  P.append({ t: tt++, k: 'punch', page: 1, seed: 3 }); // already punched
  if (kinds(1) !== 'cm,ir,ph') fail(`iron/punch: ${kinds(1)}`);
  // The paper doesn't come back with Ctrl+Z: undo takes the last letter instead.
  P.append({ t: tt++, k: 'undo' });
  if (kinds(1) !== 'cm,ir,ph' || st().pages[1].marks.some((m) => m.k === 's')) fail(`undo after paper: ${kinds(1)}`);
  // Text is untouched by any of it.
  if (docText(st()).split('\n')[0].trim() !== 'Dear Ann') fail(`paper text: ${JSON.stringify(docText(st()))}`);
  // Encode/decode and a full rebuild give the same marks.
  const rt3 = doc3.events.map((e) => decodeEvent(JSON.parse(JSON.stringify(encodeEvent(e)))));
  const R3 = new Derivation({ ...doc3, events: rt3 });
  const sig = (S) => S.pages.map((pg) => pg.marks.map((m) => [m.k, m.seed, m.n].join()).join('|')).join('#');
  if (sig(R3.state) !== sig(st())) fail('paper roundtrip differs');
  console.log('paper', process.exitCode ? 'FAILED' : 'ok');
}
// ── emptying the bin wipes a thrown-away sheet for good ──
{
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  const { purgeSheets } = await import('../js/model.js');
  const doc4 = createDoc({ id: 'wipe', title: 'wipe', machine: 'olivetti', seed: 11 });
  const W = new Derivation(doc4);
  let tt = 10;
  const type = (s) => { for (const ch of s) W.append(ch === ' ' ? { t: tt++, k: 'space' } : { t: tt++, k: 'strike', ch, m: 'olivetti', ribbon: 'black', p: 1, seed: tt }); };
  type('Keep');
  W.append({ t: tt++, k: 'sheetNew', paper: 'bond', size: 'A4' });
  type('Secret PIN');
  W.append({ t: tt++, k: 'stamp', st: 'plain', lines: ['MY NAME'], c: 'red', x: 100, y: 100, a: 0, sz: 1, seed: 3 });
  W.append({ t: tt++, k: 'draw', tool: 'pencil', pts: [10, 10, 40, 40] });
  W.append({ t: tt++, k: 'strike', ch: 'Z', m: 'olivetti', ribbon: 'black', p: 1, seed: 1 });
  W.append({ t: tt++, k: 'undo' }); // an undone letter still sits in the log
  W.append({ t: tt++, k: 'sheetDiscard', page: 1, paper: 'bond', size: 'A4' });
  type('After');
  const inkBefore = W.state.ink.olivetti, xBefore = W.state.x;
  const n = purgeSheets(doc4, [1]);
  const R = new Derivation(doc4);
  const all = doc4.events.map((e) => e.ch || (e.lines || []).join('')).join('');
  if (/[SecrtPINZ]|MY NAME/.test(all.replace(/Keep|After/g, ''))) fail(`content left in the log: ${JSON.stringify(all)}`);
  if (R.state.pages[1].marks.some((m) => m.k !== 's' && m.k !== 'cm') || R.state.pages[1].marks.some((m) => m.ch && m.ch.trim())) fail('wiped sheet still has marks');
  if (!/Keep/.test(docText(R.state)) || !/After/.test(docText(R.state))) fail(`other sheets lost: ${JSON.stringify(docText(R.state))}`);
  if (R.state.ink.olivetti !== inkBefore || R.state.x !== xBefore) fail('the ribbon or carriage changed');
  if (!(n >= 12)) fail(`changed only ${n} events`);
  // It survives storage.
  const rt4 = doc4.events.map((e) => decodeEvent(JSON.parse(JSON.stringify(encodeEvent(e)))));
  if (docText(new Derivation({ ...doc4, events: rt4 }).state) !== docText(R.state)) fail('wiped roundtrip differs');
  console.log('wipe', process.exitCode ? 'FAILED' : 'ok');
}
