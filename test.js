'use strict';
// Run with: npm test
const assert = require('assert');
const crypto = require('crypto');
const { Game, classify, beats } = require('./game');

const R = '3 4 5 6 7 8 9 10 J Q K A 2'.split(' ');
const c = (s) => s.split(' ').map((x) => R.indexOf(x.slice(0, -1)) * 4 + 'SCDH'.indexOf(x.slice(-1)));
const k = (s) => classify(c(s));

assert.equal(k('3S 4C 5D').type, 'straight');
assert.equal(k('QS KC AD').type, 'straight');
assert.equal(k('KS AC 2D'), null);
assert.equal(k('3S 4C'), null);
assert.equal(k('3S 3C 4D'), null);
assert.equal(k('4S 4C 5D 5H 6S 6C').type, 'pairs');
assert.equal(k('4S 4C 5D 5H'), null);
assert(beats(k('8H'), k('8S')));
assert(!beats(k('8S 8C'), k('7H')));
assert(!beats(k('3S 4C 5D 6D'), k('3C 4D 5S')));
assert(k('3S 4S 5S 6S').pure && !k('3S 4S 5S 6C').pure);
assert(beats(k('4C 5C 6C 7C'), k('3S 4S 5S 6S')));   // police beats police, any suit
assert(!beats(k('4C 5D 6C 7C'), k('3S 4S 5S 6S')));  // mixed never beats police
assert(!beats(k('3S 4S 5S 6S'), k('4C 5C 6C 7C')));
assert(!beats(k('5C 6C 7C'), k('3S 4S 5S 6S')));
assert(beats(k('4C 5C 6C 7C'), k('3S 4S 5S 6D')));   // police beats mixed
assert(beats(k('4C 5D 6C 7C'), k('3S 4S 5S 6D')));
{
  const q = new Game(2, crypto.randomInt, 0);
  q.hands = [c('3S 4S 5S KS'), c('4C 5D 6C 8C 9C 10C 2H')];
  assert.equal(q.play(0, c('3S 4S 5S')), null);
  assert.equal(q.play(1, c('4C 5D 6C')), 'need_pure');
  assert.deepEqual(q.botMove(1), c('8C 9C 10C'));
}
assert(beats(k('3S 3C 3D 3H'), k('2H')));
assert(!beats(k('3S 3C 3D 3H'), k('2S 2H')));
assert(!beats(k('3S 3C 3D 3H'), k('AH')));
assert(!beats(k('4S 4C 5D 5H 6S 6C'), k('2S')));

// Going out: the others may still answer, then the next seat leads.
const g = new Game(3, crypto.randomInt, 0);
g.hands = [c('AH'), c('3S 4S'), c('5S 6S')];
assert.equal(g.play(0, c('AH')), null);
assert.equal(g.turn, 1);
assert.equal(g.pass(1), null);
assert.equal(g.pass(2), null);
assert.equal(g.turn, 1);
assert.equal(g.last, null);
assert.equal(g.pass(1), 'must_lead');
assert.equal(g.play(2, c('5S')), 'not_your_turn');

let games = 0;
for (let n = 2; n <= 4; n++) for (let i = 0; i < 3000; i++) {
  const x = new Game(n, (m) => crypto.randomInt(m), i % 2 ? i % n : null);
  let steps = 0;
  while (!x.over) {
    assert(++steps < 600, 'game got stuck');
    const s = x.turn;
    const m = x.botMove(s);
    assert.equal(m ? x.play(s, m) : x.pass(s), null);
  }
  assert.deepEqual([...x.finished].sort(), Array.from({ length: n }, (_, j) => j));
  games++;
}
console.log('OK: rules checked, ' + games + ' full games played');

// ---------- Kate, Pok Kdeng, Klah Klok ----------
const { Kate, beatsCard } = require('./kate');
const { Pok, evaluate, compare } = require('./pok');
const { Klok } = require('./klok');
const rnd = (m) => crypto.randomInt(m);
const zero = (a) => assert.equal(a.reduce((x, y) => x + y, 0), 0);

assert(beatsCard(c('AS')[0], c('KS')[0]));
assert(beatsCard(c('3S')[0], c('2S')[0]));
assert(!beatsCard(c('AH')[0], c('KS')[0]));

const e = (s) => evaluate(c(s));
assert.deepEqual([e('9S KD').name, e('9S KD').score, e('9S KD').mult], ['pok', 9, 1]);
assert.deepEqual([e('4S 4D').name, e('4S 4D').score, e('4S 4D').mult], ['pok', 8, 2]);
assert.deepEqual([e('2S 3S').score, e('2S 3S').mult], [5, 2]);
assert.deepEqual([e('AS 2S 6S').score, e('AS 2S 6S').mult], [9, 3]);
assert.equal(e('5S 6D 7C').name, 'straight');
assert.equal(e('QS KS AS').name, 'straightflush');
assert.equal(e('JS JD KC').name, 'faces');
assert.equal(e('7S 7D 7C').mult, 5);
assert.equal(compare(e('8S KD'), e('7S 7D 7C')), 1);
assert.equal(compare(e('9S KD'), e('8S KC')), 1);
assert.equal(compare(e('JS JD KC'), e('4S 5D KC')), 1);
assert.equal(compare(e('2S 3D'), e('KS 5D')), 0);

for (let i = 0; i < 6000; i++) {
  const n = 2 + (i % 5), k = new Kate(n, rnd, { starter: i % 3 ? null : 0 });
  let steps = 0;
  while (!k.over) {
    assert(++steps < 50);
    for (let s = 0; s < n; s++) for (const p of k.view(s).plays) assert(p.up || p.seat === s || p.card === null);
    if (i % 7 === 0) k.auto(); else assert.equal(k.move(k.turn, k.bot(k.turn)), null);
  }
  assert.equal(k.finished.length, n); assert(!k.out.has(k.finished[0])); zero(k.deltas);
}
for (let i = 0; i < 6000; i++) {
  const n = 1 + (i % 8), banker = n > 1 && i % 2 ? i % n : -1;
  const p = new Pok(n, rnd, { banker, points: Array(n).fill(1000) });
  let steps = 0;
  while (!p.over) {
    assert(++steps < 60);
    const v = p.view(-1);
    v.hands.forEach((h) => assert(h.name === 'pok' || h.cards.every((x) => x === null)));
    const s = p.hands.findIndex((_, x) => p.waiting(x));
    if (rnd(5) === 0) { p.auto(); continue; }
    const stage = p.stage;
    assert.equal(p.move(s, p.phase === 'bank' ? { t: 'draw' } : p.bot(s)), null);
    assert(p.stage !== stage || !p.waiting(s), 'one choice per phase');
  }
  if (banker >= 0) zero(p.deltas);
  assert([...p.hands, p.bank].every((h) => h.length <= 3));
}
let paid = 0, bet = 0;
for (let i = 0; i < 20000; i++) {
  const k = new Klok(3, rnd, { banker: i % 2 ? 1 : -1, points: [1000, 1000, 1000] });
  assert.equal(k.move(0, { t: 'bet', pick: 6, amount: 10 }), 'invalid');
  assert.equal(k.move(0, { t: 'bet', pick: 2, amount: 100 }), null);
  k.roll();
  if (i % 2) zero(k.deltas);
  paid += k.deltas[0]; bet += 100;
  assert.equal(k.deltas[0], (k.dice.filter((d) => d === 2).length || -1) * 100);
}
assert(paid / bet < -0.03 && paid / bet > -0.13);
const { Siku } = require('./siku');
const { rank } = require('./game');
let empty = 0;
for (let i = 0; i < 12000; i++) {
  const n = 2 + (i % 5), s = new Siku(n, rnd, { starter: i % 3 ? null : 0 });
  let steps = 0;
  while (!s.over) {
    assert(++steps < 300);
    const all = [...s.deck, ...s.hands.flat(), ...s.pairs.flat(2), ...s.pile.map((p) => p.c), ...(s.open === null ? [] : [s.open])];
    assert.equal(new Set(all).size, 52); assert.equal(all.length, 52);
    assert.equal(s.view(-1).hand.length, 0);
    if (s.turn === null || i % 7 === 0) { s.auto(); continue; }
    if (s.step === 'match') {
      const wrong = s.hands[s.turn].find((x) => rank(x) !== rank(s.open));
      if (wrong !== undefined) assert.equal(s.move(s.turn, { t: 'card', card: wrong }), 'no_match');
    }
    assert.equal(s.move((s.turn + 1) % n, { t: 'card', card: 0 }), 'not_your_turn');
    assert.equal(s.move(s.turn, s.bot(s.turn)), null);
  }
  zero(s.deltas);
  assert(s.pairs.flat().every(([a, b]) => rank(a) === rank(b)));
  if (s.finished.length) assert.equal(s.count(s.finished[0]), 0); else { empty++; assert.equal(s.deck.length, 0); }
}
const { SikuThai, isPair, split } = require('./sikuthai');
const pr = (s) => isPair(...c(s));
assert(pr('AS 9D') && pr('2S 8D') && pr('3S 7D') && pr('4S 6D') && pr('5S 5D') && pr('10S 10D') && pr('KS KD'));
assert(!pr('10S JD') && !pr('9S 9D') && !pr('QS KD') && !pr('AS AD') && !pr('4S 5D'));
assert.equal(split(c('AS 9D 9H 5S 5D KS')).pairs.length, 2);
assert.equal(split(c('AS 9D 4H 6S JD JS')).pairs.length, 3);
let draws = 0;
for (let i = 0; i < 12000; i++) {
  const n = 2 + (i % 5), s = new SikuThai(n, rnd, { starter: i % 3 ? null : 0 });
  let steps = 0;
  while (!s.over) {
    assert(++steps < 900);
    if (s.step === 'take') assert(s.deck.length > 0);
    const all = [...s.deck, ...s.hands.flat(), ...s.pile.map((p) => p.c), ...(s.open === null ? [] : [s.open])];
    assert.equal(new Set(all).size, 52); assert.equal(all.length, 52);
    const other = s.view((s.turn + 1) % n);
    if (other.taken && other.taken.from === 'deck') assert.equal(other.taken.card, null);
    assert.equal(other.winPairs, null);
    if (s.step === 'take' && s.open === null) assert.equal(s.move(s.turn, { t: 'take', from: 'last' }), 'invalid');
    assert.equal(s.move((s.turn + 1) % n, { t: 'take', from: 'deck' }), 'not_your_turn');
    if (i % 7 === 0) s.auto(); else assert.equal(s.move(s.turn, s.bot(s.turn)), null);
  }
  zero(s.deltas);
  if (s.finished.length) assert.equal(split(s.hands[s.finished[0]]).pairs.length, 3); else draws++;
}
console.log('OK: Siku Thai style (hands without a winner: ' + draws + ' of 12000)');
console.log('OK: Kate, Siku Khmer, Pok Kdeng and Klah Klok (Siku Khmer hands without a winner: ' + empty + ' of 12000)');
