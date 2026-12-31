'use strict';
// Pok Kdeng: get closer to 9 than the banker. Played with free points.
const { shuffledDeck, rank } = require('./game');

const POK = { betSeconds: 15, drawSeconds: 15, bets: [10, 50, 100, 200] };

const points = (c) => { const r = rank(c); return r === 12 ? 2 : r === 11 ? 1 : r <= 6 ? r + 3 : 0; }; // 10 J Q K = 0
const total = (cards) => cards.reduce((s, c) => s + points(c), 0) % 10;
const order = (c) => (rank(c) + 1) % 13; // "2" = 0 ... "A" = 12

// level decides who wins, score breaks ties inside a level, mult is the "kdeng"
function evaluate(cards) {
  const score = total(cards), flush = cards.every((c) => c % 4 === cards[0] % 4);
  if (cards.length === 2) {
    const mult = flush || rank(cards[0]) === rank(cards[1]) ? 2 : 1;
    return score >= 8 ? { name: 'pok', level: 9, score, mult } : { name: 'points', level: 0, score, mult };
  }
  const o = cards.map(order).sort((a, b) => a - b);
  if (o[0] === o[2]) return { name: 'triple', level: 6, score: o[0], mult: 5 };
  if (o[1] === o[0] + 1 && o[2] === o[1] + 1) {
    return flush ? { name: 'straightflush', level: 5, score: 0, mult: 5 } : { name: 'straight', level: 4, score: 0, mult: 3 };
  }
  if (cards.every((c) => rank(c) >= 8 && rank(c) <= 10)) return { name: 'faces', level: 3, score: 0, mult: 3 };
  return { name: 'points', level: 0, score, mult: flush ? 3 : 1 };
}
const compare = (a, b) => Math.sign(a.level - b.level || a.score - b.score);

class Pok {
  // banker: a seat number, or -1 when the computer is the banker
  constructor(n, randomInt, { banker = -1, points: wallet = [] } = {}) {
    this.n = n;
    this.banker = banker;
    this.wallet = wallet;
    this.deck = shuffledDeck(randomInt);
    this.phase = 'bet';
    this.bets = Array(n).fill(null); // null = still choosing, 0 = sits out
    this.hands = Array.from({ length: n }, () => []);
    this.bank = []; // the computer's hand
    this.done = Array(n).fill(false);
    this.bankDone = false;
    this.stage = 0;
    this.seconds = POK.betSeconds;
    this.over = false;
    this.deltas = null;
    if (banker >= 0) this.bets[banker] = 0;
  }

  bankHand() { return this.banker < 0 ? this.bank : this.hands[this.banker]; }
  waiting(seat) {
    if (this.over) return false;
    if (this.phase === 'bet') return this.bets[seat] === null;
    if (this.phase === 'draw') return this.bets[seat] > 0 && !this.done[seat];
    return seat === this.banker && !this.bankDone;
  }
  count(seat) { return this.hands[seat].length; }

  move(seat, m) {
    if (!this.waiting(seat)) return 'not_your_turn';
    if (this.phase === 'bet') {
      if (m.t !== 'bet' || !(POK.bets.includes(m.amount) || m.amount === 0)) return 'invalid';
      if (m.amount > this.wallet[seat]) return 'no_points';
      this.bets[seat] = m.amount;
    } else {
      if (m.t !== 'draw' && m.t !== 'stay') return 'invalid';
      if (m.t === 'draw') this.hands[seat].push(this.deck.pop());
      if (this.phase === 'bank') this.bankDone = true; else this.done[seat] = true;
    }
    this.advance();
    return null;
  }

  advance() {
    if ([...Array(this.n).keys()].some((i) => this.waiting(i))) return;
    if (this.phase === 'bet') this.deal();
    else if (this.phase === 'draw') this.bankTurn();
    else this.settle();
  }

  deal() {
    if (!this.bets.some((b) => b > 0)) { this.settle(); return; }
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < this.n; i++) if (this.bets[i] > 0) this.hands[i].push(this.deck.pop());
      this.bankHand().push(this.deck.pop());
    }
    this.stage++;
    this.phase = 'draw';
    this.seconds = POK.drawSeconds;
    this.hands.forEach((h, i) => { if (this.bets[i] > 0 && evaluate(h).name === 'pok') this.done[i] = true; });
    if (evaluate(this.bankHand()).name === 'pok') this.settle(); // the banker's pok ends the round at once
    else this.advance();
  }

  bankTurn() {
    this.phase = 'bank';
    this.stage++;
    // Everyone else already showed a pok: a third card cannot help.
    if (this.hands.every((h, i) => !(this.bets[i] > 0) || (h.length === 2 && evaluate(h).name === 'pok'))) { this.settle(); return; }
    if (this.banker < 0) {
      if (total(this.bank) <= 4) this.bank.push(this.deck.pop());
      this.settle();
    }
  }

  settle() {
    this.over = true;
    this.phase = 'over';
    this.stage++;
    this.deltas = Array(this.n).fill(0);
    const bank = this.bankHand();
    if (!bank.length) return;
    const b = evaluate(bank);
    this.hands.forEach((h, i) => {
      if (!(this.bets[i] > 0)) return;
      const p = evaluate(h), r = compare(p, b);
      const d = r > 0 ? this.bets[i] * p.mult : r < 0 ? -this.bets[i] * b.mult : 0;
      this.deltas[i] += d;
      if (this.banker >= 0) this.deltas[this.banker] -= d;
    });
  }

  // Time is up: those who did not bet sit out, the others keep their cards.
  auto() {
    if (this.phase === 'bet') this.bets = this.bets.map((b) => (b === null ? 0 : b));
    else if (this.phase === 'draw') this.done.fill(true);
    else { this.settle(); return; }
    this.advance();
  }
  // Someone who is away never bets.
  idle() { return this.phase === 'bet' ? { t: 'bet', amount: 0 } : { t: 'stay' }; }
  bot(seat) {
    if (this.phase === 'bet') return { t: 'bet', amount: this.wallet[seat] >= 50 && seat % 2 ? 50 : 10 };
    return { t: total(this.hands[seat]) <= 4 ? 'draw' : 'stay' };
  }

  view(seat) {
    const see = (h, mine) => {
      if (!h.length) return { cards: [] };
      const e = evaluate(h);
      // A pok is shown to everyone at once; other hands stay hidden until the end.
      if (this.over || mine || e.name === 'pok') return { cards: h, name: e.name, score: total(h), mult: e.mult };
      return { cards: h.map(() => null) };
    };
    return {
      pokPhase: this.phase,
      bankSeat: this.banker,
      bank: this.banker < 0 ? see(this.bank, false) : null,
      bets: this.bets,
      done: this.done,
      hands: this.hands.map((h, i) => see(h, i === seat)),
      chips: POK.bets,
    };
  }
}

module.exports = { Pok, POK, evaluate, compare };
