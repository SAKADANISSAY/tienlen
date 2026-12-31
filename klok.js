'use strict';
// Klah Klok: bet free points on six pictures, then three dice are rolled under the bowl.
const KLOK = { seconds: 20, chips: [10, 50, 100, 200], maxTotal: 1000 };
// Pictures: 0 tiger, 1 gourd, 2 rooster, 3 prawn, 4 crab, 5 fish

class Klok {
  // banker: a seat number, or -1 when the computer is the banker
  constructor(n, randomInt, { banker = -1, points = [] } = {}) {
    this.n = n;
    this.randomInt = randomInt;
    this.banker = banker;
    this.wallet = points;
    this.bets = Array.from({ length: n }, () => Array(6).fill(0));
    this.done = Array(n).fill(false);
    if (banker >= 0) this.done[banker] = true;
    this.dice = null;
    this.stage = 0;
    this.seconds = KLOK.seconds;
    this.over = false;
    this.deltas = null;
  }

  waiting(seat) { return !this.over && !this.done[seat]; }
  count() { return 0; }
  sum(seat) { return this.bets[seat].reduce((a, b) => a + b, 0); }

  move(seat, m) {
    if (!this.waiting(seat)) return 'not_your_turn';
    if (m.t === 'bet') {
      if (!KLOK.chips.includes(m.amount) || !Number.isInteger(m.pick) || m.pick < 0 || m.pick > 5) return 'invalid';
      if (this.sum(seat) + m.amount > Math.min(this.wallet[seat], KLOK.maxTotal)) return 'no_points';
      this.bets[seat][m.pick] += m.amount;
    } else if (m.t === 'clear') this.bets[seat].fill(0);
    else if (m.t === 'ready') {
      this.done[seat] = true;
      if (this.done.every(Boolean)) this.roll();
    } else return 'invalid';
    return null;
  }

  roll() {
    this.dice = [0, 0, 0].map(() => this.randomInt(6));
    this.over = true;
    this.stage++;
    // Each matching die pays the bet once; no match loses it.
    this.deltas = this.bets.map((row) => row.reduce((sum, bet, pic) => {
      const hits = this.dice.filter((d) => d === pic).length;
      return sum + (hits ? bet * hits : -bet);
    }, 0));
    if (this.banker >= 0) this.deltas[this.banker] = -this.deltas.reduce((a, b) => a + b, 0);
  }

  auto() { this.roll(); }
  idle() { return { t: 'ready' }; } // someone who is away places no more bets
  bot(seat) {
    const amount = KLOK.chips[this.randomInt(2)];
    if (this.bets[seat].filter(Boolean).length < 2 && this.sum(seat) + amount <= this.wallet[seat]) {
      return { t: 'bet', pick: this.randomInt(6), amount };
    }
    return { t: 'ready' };
  }

  view() {
    return { bets: this.bets, done: this.done, dice: this.dice, bankSeat: this.banker, chips: KLOK.chips };
  }
}

module.exports = { Klok, KLOK };
