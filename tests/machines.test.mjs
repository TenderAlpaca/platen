// Model-level checks for the ten new machines' mechanics.
import { createDoc, Derivation, docText, colOf, pitchOf, encodeEvent, decodeEvent, markBBox, baselineY } from '../js/model.js';
import { MACHINES, machineById, propWidth, fontSizeFor, capsOf, substituteFor, GROUPS, DESKS } from '../js/profiles.js';

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const typeIn = (D, m, text, t0, gap = 200) => {
  let t = t0;
  for (const ch of text) {
    if (ch === ' ') D.append({ t, k: 'space' });
    else D.append({ t, k: 'strike', ch, m, ribbon: 'black', p: 1, seed: (t * 2654435761) >>> 0 });
    t += gap;
  }
  return t;
};

// Profiles sanity.
ok(MACHINES.length === 17, `17 machines (${MACHINES.length})`);
ok(new Set(MACHINES.map((m) => m.id)).size === 17, 'unique ids');
ok(MACHINES.every((m) => GROUPS.some(([g]) => g === m.group)), 'every machine in a group');
ok(MACHINES.every((m) => DESKS[m.theme.desk]), 'every desk exists');

// IBM Executive: proportional spacing.
{
  const doc = createDoc({ id: 'e', title: 't', machine: 'executive', seed: 7 });
  const D = new Derivation(doc);
  const x0 = D.state.x;
  typeIn(D, 'executive', 'mill', 1000);
  const want = (5 + 2 + 2 + 2) * 72 / 32;
  ok(Math.abs(D.state.x - x0 - want) < 1e-6, `Executive "mill" advances ${want}pt (${(D.state.x - x0).toFixed(3)})`);
  D.append({ t: 5000, k: 'back' });
  ok(Math.abs(D.state.x - x0 - (want - 4.5)) < 1e-6, 'Backspace moves back one l (2 units)');
  D.append({ t: 5100, k: 'strike', ch: 'l', m: 'executive', ribbon: 'black', p: 1, seed: 1 });
  let t = typeIn(D, 'executive', ' Wide and thin: WM il.', 6000);
  ok(docText(D.state) === 'mill Wide and thin: WM il.', `Executive text export: ${JSON.stringify(docText(D.state))}`);
  const mk = D.state.pages[0].marks.find((m) => m.ch === 'W');
  ok(mk.w === 5 * 72 / 32 && markBBox(mk).w > mk.w, 'mark stores its width; bbox covers it');
  D.append({ t: t++, k: 'correct', mode: 'fluidWord' });
  const f = D.state.pages[0].marks.at(-1);
  ok(f.k === 'f' && Math.abs(f.x1 - f.x0 - (2 + 2) * 72 / 32 - 2.25) < 3, `fluidWord covers "il." (${(f.x1 - f.x0).toFixed(2)}pt)`);
  ok(fontSizeFor('executive', machineById('executive').pitchCpi) === 11, 'Executive font size 11');
  ok(propWidth(machineById('executive'), 'é') === 3 * 72 / 32, 'accented letters take their base width');
  const D2 = new Derivation(doc);
  ok(docText(D2.state) === docText(D.state) && D2.state.x === D.state.x, 'Executive rebuild identical');
}

// Olympia SG1: 11 characters per inch.
{
  const doc = createDoc({ id: 's', title: 't', machine: 'sg1', seed: 3 });
  const D = new Derivation(doc);
  const x0 = D.state.x;
  typeIn(D, 'sg1', 'Hello world', 1000);
  ok(Math.abs(D.state.x - x0 - 11 * 72 / 11) < 1e-6, 'SG1 advances 72/11 pt per character');
  ok(docText(D.state) === 'Hello world', 'SG1 text');
}

// Hammond: type shuttle swap.
{
  const doc = createDoc({ id: 'h', title: 't', machine: 'hammond', seed: 5 });
  const D = new Derivation(doc);
  let t = typeIn(D, 'hammond', 'up ', 1000);
  D.append({ t: t++, k: 'shuttle', f: 1 });
  t = typeIn(D, 'hammond', 'it', t);
  D.append({ t: t++, k: 'shuttle', f: 0 });
  t = typeIn(D, 'hammond', 'x', t);
  const ms = D.state.pages[0].marks;
  ok(ms.map((m) => m.f || 0).join('') === '00110', `faces per strike: ${ms.map((m) => m.f || 0).join('')}`);
  const rt = doc.events.map((e) => decodeEvent(JSON.parse(JSON.stringify(encodeEvent(e)))));
  const D2 = new Derivation({ ...doc, events: rt });
  ok(D2.state.pages[0].marks.map((m) => m.f || 0).join('') === '00110', 'shuttle survives encode/decode');
  D.append({ t: t++, k: 'undo' }); // removes x
  D.append({ t: t++, k: 'undo' }); // removes shuttle → italic again
  ok(D.state.face === 1, 'undo restores the italic shuttle');
  D.append({ t: t++, k: 'strike', ch: 'y', m: 'hammond', ribbon: 'black', p: 1, seed: 3 });
  ok(D.state.pages[0].marks.at(-1).f === 1, 'next strike prints italic');
  // Other machines ignore the face.
  D.append({ t: t++, k: 'machine', m: 'olivetti' });
  D.append({ t: t++, k: 'strike', ch: 'z', m: 'olivetti', ribbon: 'black', p: 1, seed: 4 });
  ok(!D.state.pages[0].marks.at(-1).f, 'Olivetti ignores the Hammond shuttle');
}

// Lettera 82: rushed strikes misalign; caps sometimes half-shift.
{
  const doc = createDoc({ id: 'l', title: 't', machine: 'lettera82', seed: 9 });
  const D = new Derivation(doc);
  let t = typeIn(D, 'lettera82', 'slowly typed', 1000, 400);
  const slow = D.state.pages[0].marks.filter((m) => m.ox || m.oy).length;
  D.append({ t: t++, k: 'return' });
  t = typeIn(D, 'lettera82', 'rushed letters', t + 1000, 40);
  const fast = D.state.pages[0].marks.slice(-13).filter((m) => m.ox || m.oy).length;
  ok(slow === 0 && fast >= 12, `misalignment only when rushed (slow ${slow}, fast ${fast})`);
  const caps = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(8);
  D.append({ t: t++, k: 'return' });
  for (let i = 0; i < 60; i++) {
    if (i % 50 === 49) D.append({ t: t++, k: 'return' });
    D.append({ t: (t += 300), k: 'strike', ch: caps[i], m: 'lettera82', ribbon: 'black', p: 1, seed: i * 7919 });
  }
  const hs = D.state.pages[0].marks.slice(-60).filter((m) => m.hs).length;
  ok(hs >= 3 && hs <= 18, `half-shifted capitals ${hs}/60 (expected around ${Math.round(60 * 0.16 * 0.8)})`);
  const D2 = new Derivation(doc);
  const sig = (S) => S.pages[0].marks.map((m) => `${m.ox || 0}|${m.oy || 0}|${m.hs || 0}`).join(',');
  ok(sig(D2.state) === sig(D.state), 'flaws are deterministic on rebuild');
}

// Royal Classic: line spacing slips.
{
  const doc = createDoc({ id: 'r', title: 't', machine: 'royalclassic', seed: 11, settings: { margins: { t: 5, b: 5, l: 25, r: 25 } } });
  const D = new Derivation(doc);
  let t = 1000, slips = 0, steps = [];
  for (let i = 0; i < 60; i++) {
    D.append({ t: t++, k: 'strike', ch: 'a', m: 'royalclassic', ribbon: 'black', p: 1, seed: i });
    const h0 = D.state.half;
    const fx = D.append({ t: (t += 500), k: 'return' });
    if (fx.slip) slips++;
    steps.push(D.state.half - h0);
    if (D.state.half > 120) { D.append({ t: t++, k: 'sheetNew', paper: 'bond', size: 'A4' }); }
  }
  ok(slips >= 2 && slips <= 16, `slips ${slips}/60 (expected around ${Math.round(60 * 0.14 * 0.8)})`);
  ok(steps.every((s) => s === 2 || s === 1 || s === 0), 'a slip is half a line short');
  const D2 = new Derivation(doc);
  ok(D2.state.half === D.state.half && D2.state.page === D.state.page, 'slips are deterministic on rebuild');
  // Olivetti never slips.
  const d2 = createDoc({ id: 'o', title: 't', machine: 'olivetti', seed: 11 });
  const O = new Derivation(d2);
  let s2 = 0;
  for (let i = 0; i < 40; i++) { if (O.append({ t: 100 + i, k: 'return' }).slip) s2++; }
  ok(s2 === 0, 'Olivetti never slips');
}

// Sholes & Glidden helpers.
{
  const p = machineById('sholes');
  ok(capsOf(p, 'q') === 'Q' && capsOf(p, 'é') === 'É' && capsOf(p, '3') === '3', 'caps-only mapping');
  ok(substituteFor(p, '1')[0] === 'I' && substituteFor(p, '0')[0] === 'O', 'auto-type uses I and O for 1 and 0');
  ok(capsOf(machineById('olivetti'), 'q') === 'q', 'other machines keep lowercase');
}

// Registration slack: going back and retyping never lands exactly on the original.
{
  const doc = createDoc({ id: 'k', title: 't', machine: 'olivetti', seed: 21 });
  const D = new Derivation(doc);
  let t = typeIn(D, 'olivetti', 'abc', 1000);
  const fresh = D.state.pages[0].marks.slice(0, 3);
  ok(fresh.every((m) => !m.ox && !m.oy), 'first pass: no offsets');
  D.append({ t: t++, k: 'moveTo', col: colOf(D.state) - 1, halfLine: D.state.half }); // ← arrow
  t = typeIn(D, 'olivetti', 'c', t);
  const re = D.state.pages[0].marks.at(-1);
  ok(Math.abs(re.x - fresh[2].x) < 1e-9 && Math.abs(re.ox) >= 0.3, `arrow back + retype lands off by ${re.ox.toFixed(2)}pt`);
  t = typeIn(D, 'olivetti', 'de', t);
  ok(D.state.pages[0].marks.slice(-2).every((m) => !m.ox && !m.oy), 'typing on into fresh paper is normal again');
  // Backspace over a word and retype it: one consistent offset for the whole run.
  for (let i = 0; i < 3; i++) D.append({ t: t++, k: 'back' });
  t = typeIn(D, 'olivetti', 'cde', t);
  const run = D.state.pages[0].marks.slice(-3);
  ok(run.every((m) => m.ox && Math.abs(m.ox - run[0].ox) < 1e-9), `retyped run shares one offset (${run[0].ox.toFixed(2)}pt)`);
  // Platen rolled away and back: vertical misregistration.
  D.append({ t: t++, k: 'platen', halfLines: -1 });
  D.append({ t: t++, k: 'platen', halfLines: 1 });
  t = typeIn(D, 'olivetti', 'f', t);
  ok(Math.abs(D.state.pages[0].marks.at(-1).oy) > 0.05, `platen roll shifts the line (${D.state.pages[0].marks.at(-1).oy.toFixed(2)}pt)`);
  D.append({ t: t++, k: 'return' });
  t = typeIn(D, 'olivetti', 'gh', t);
  ok(D.state.pages[0].marks.slice(-2).every((m) => !m.ox && !m.oy), 'carriage return re-seats everything');
  // Dead-key accent + letter: no carriage movement, no offset.
  D.append({ t: t++, k: 'strike', ch: '´', m: 'olivetti', ribbon: 'black', p: 1, seed: 5, d: 1 });
  D.append({ t: t++, k: 'strike', ch: 'e', m: 'olivetti', ribbon: 'black', p: 1, seed: 6 });
  ok(D.state.pages[0].marks.slice(-2).every((m) => !m.ox && !m.oy), 'dead-key accent and letter stay aligned');
  const D2 = new Derivation(doc);
  const sig = (S) => S.pages[0].marks.map((m) => `${(m.ox || 0).toFixed(4)}|${(m.oy || 0).toFixed(4)}`).join(',');
  ok(sig(D2.state) === sig(D.state), 'slack is deterministic on rebuild');
  // Precise machines barely move.
  const d3 = createDoc({ id: 'n', title: 't', machine: 'selectric', seed: 21 });
  const Sx = new Derivation(d3);
  let t3 = typeIn(Sx, 'selectric', 'ab', 1000);
  Sx.append({ t: t3++, k: 'back' });
  typeIn(Sx, 'selectric', 'b', t3);
  const so = Math.abs(Sx.state.pages[0].marks.at(-1).ox);
  ok(so > 0 && so < 0.2, `Selectric re-strike is much tighter (${so.toFixed(3)}pt)`);
}

// Ribbon colours.
{
  const doc = createDoc({ id: 'rb', title: 't', machine: 'olivetti', seed: 31 });
  const D = new Derivation(doc);
  let t = 1000;
  const strike = (ch) => D.append({ t: t++, k: 'strike', ch, m: 'olivetti', ribbon: D.state.ribbon, p: 1, seed: t });
  strike('a');
  D.append({ t: t++, k: 'ribbonNew', c: 'blue' });
  strike('b');
  D.append({ t: t++, k: 'ribbonColor', c: 'red' });
  strike('c');
  D.append({ t: t++, k: 'ribbonColor', c: 'black' }); // not on this spool any more: ignored
  strike('d');
  D.append({ t: t++, k: 'ribbonColor', c: 'blue' });
  strike('e');
  D.append({ t: t++, k: 'machine', m: 'selectric' }); // single-colour film ribbon, its own spool: black
  D.append({ t: t++, k: 'strike', ch: 'f', m: 'selectric', ribbon: D.state.ribbon, p: 1, seed: 9 });
  const rbs = D.state.pages[0].marks.map((m) => m.rb).join(',');
  ok(rbs === 'black,blue,red,red,blue,black', `ribbon colours per strike: ${rbs}`);
  const rt = doc.events.map((e) => decodeEvent(JSON.parse(JSON.stringify(encodeEvent(e)))));
  const D2 = new Derivation({ ...doc, events: rt });
  ok(D2.state.pages[0].marks.map((m) => m.rb).join(',') === rbs, 'colours survive encode/decode');
  const old = decodeEvent([5, 0, 'x', 'olivetti', 1, 100, 7]);
  ok(old.ribbon === 'red' && decodeEvent([5, 0, 'x', 'olivetti', 0, 100, 7]).ribbon === 'black', 'old 0/1 ribbon codes still read as black/red');
}

// Desk marks: coffee, thumbprints, pencil and pen.
{
  const doc = createDoc({ id: 'pm', title: 't', machine: 'olivetti', seed: 5 });
  const D = new Derivation(doc);
  let t = 1000;
  for (const ch of 'Hi there') D.append(ch === ' ' ? { t: t++, k: 'space' } : { t: t++, k: 'strike', ch, m: 'olivetti', ribbon: 'black', p: 1, seed: t });
  const textBefore = docText(D.state);
  D.append({ t: t++, k: 'ribbonNew', c: 'green' });
  D.append({ t: t++, k: 'stain', s: 'ring', x: 300.4, y: 400.2, r: 42.5, a: 0, v: 1, seed: 123456789 });
  D.append({ t: t++, k: 'stain', s: 'thumb', x: 100, y: 120, r: 23.1, a: -0.42, v: 0.7, seed: 42 });
  D.append({ t: t++, k: 'draw', tool: 'pen', pts: [72, 300, 80.5, 301.2, 95.3, 298.7] });
  D.append({ t: t++, k: 'stain', s: 'nonsense', x: 1, y: 1, r: 3, seed: 1 });
  const pg = D.state.pages[0];
  const pm = pg.marks.filter((m) => m.k === 'st' || m.k === 'd');
  ok(pm.length === 3, `three desk marks (${pm.length}); unknown stain ignored`);
  ok(pm[1].rb === 'green', 'thumbprint in the new ribbon colour');
  ok(docText(D.state) === textBefore, 'desk marks never show up in the text');
  const bb = markBBox(pm[2]);
  ok(bb.x <= 72 && bb.x + bb.w >= 95.3 && bb.y <= 298.7, 'stroke bounding box covers its points');
  const rt = doc.events.map((e) => decodeEvent(JSON.parse(JSON.stringify(encodeEvent(e)))));
  const D2 = new Derivation({ ...doc, events: rt });
  const pm2 = D2.state.pages[0].marks.filter((m) => m.k === 'st' || m.k === 'd');
  ok(JSON.stringify(pm2.map(({ i, ...m }) => m)) === JSON.stringify(pm.map(({ i, ...m }) => m)), 'desk marks survive encode/decode exactly');
  D.append({ t: t++, k: 'undo' }); // the ignored stain
  D.append({ t: t++, k: 'undo' });
  ok(D.state.pages[0].marks.filter((m) => m.k === 'd').length === 0, 'undo takes back the pen line');
  // A blank sheet trashed: the carriage goes back under the text, not under a coffee ring at the bottom.
  const D3 = new Derivation(createDoc({ id: 'pm3', title: 't', machine: 'olivetti', seed: 6 }));
  t = 1;
  D3.append({ t: t++, k: 'strike', ch: 'a', m: 'olivetti', ribbon: 'black', p: 1, seed: 1 });
  const yText = D3.state.pages[0].marks[0].y;
  D3.append({ t: t++, k: 'stain', s: 'ring', x: 300, y: 780, r: 40, a: 0, v: 1, seed: 3 });
  D3.append({ t: t++, k: 'sheetNew', paper: 'bond', size: 'A4' });
  D3.append({ t: t++, k: 'sheetDiscard', page: 1, paper: 'bond', size: 'A4', to: 0 });
  ok(D3.state.page === 0 && D3.state.y0 + D3.state.half * 6 < yText + 40, 'reinsert ignores coffee rings when finding the last line');
}

// Stamps and redaction.
{
  const doc = createDoc({ id: 'sr', title: 't', machine: 'underwood', seed: 9 });
  const D = new Derivation(doc);
  let t = 1;
  for (const ch of 'Agent John Smith met us') D.append(ch === ' ' ? { t: t++, k: 'space' } : { t: t++, k: 'strike', ch, m: 'underwood', ribbon: 'black', p: 1, seed: t });
  const st = D.state.pages[0].marks.filter((m) => m.k === 's');
  const y = st[0].y, J = st.find((m) => m.ch === 'J'), h = st.filter((m) => m.ch === 'h').at(-1);
  // Bar over "John Smith".
  D.append({ t: t++, k: 'redact', st: 'marker', r: [J.x - 1, y - 10, h.x + 7.2 + 1, y + 3.5], seed: 77 });
  ok(docText(D.state) === 'Agent ██████████ met us', `redacted text export: ${JSON.stringify(docText(D.state))}`);
  D.append({ t: t++, k: 'stamp', st: 'double', lines: ['TOP SECRET'], c: 'red', x: 300, y: 200, a: -0.061, sz: 1, seed: 5 });
  D.append({ t: t++, k: 'stamp', st: 'nope', lines: ['X'], c: 'red', x: 1, y: 1, seed: 1 });
  D.append({ t: t++, k: 'stamp', st: 'box', lines: ['X'], c: 'chartreuse', x: 1, y: 1, seed: 1 });
  const pm = D.state.pages[0].marks.filter((m) => m.k === 'sp' || m.k === 'rd');
  ok(pm.length === 2, `one bar, one stamp; bad style and ink ignored (${pm.length})`);
  ok(docText(D.state) === 'Agent ██████████ met us', 'stamps never show up in the text');
  const rt = doc.events.map((e) => decodeEvent(JSON.parse(JSON.stringify(encodeEvent(e)))));
  const D2 = new Derivation({ ...doc, events: rt });
  const pm2 = D2.state.pages[0].marks.filter((m) => m.k === 'sp' || m.k === 'rd');
  ok(JSON.stringify(pm2.map(({ i, ...m }) => m)) === JSON.stringify(pm.map(({ i, ...m }) => m)), 'stamps and bars survive encode/decode exactly');
  const bb = markBBox(pm[1]);
  ok(bb.x < 300 - 60 && bb.x + bb.w > 300 + 60, 'stamp box is generous');
}

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
