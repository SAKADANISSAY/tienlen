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
