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
